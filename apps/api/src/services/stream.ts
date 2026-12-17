import { createHmac, timingSafeEqual } from "node:crypto";
import type { ChapterDTO, MarkerDTO, StreamResponseDTO, SubtitleDTO, StreamVariantDTO } from "@ssa/shared";
import { env } from "../env";
import { prisma } from "../db";
import { fail } from "../errors";
import { providerRegistry } from "../lib/providers";
import { chaptersFromRows } from "../lib/format";

const STREAM_TTL_SECONDS = 7_200;

function hmac(payload: string): string {
  return createHmac("sha256", env.JWT_SECRET).update(payload).digest("base64url");
}

function assetSignature(episodeId: number, providerId: string, quality: string, src: string, exp: number): string {
  return hmac(`${episodeId}\n${providerId}\n${quality}\n${src}\n${exp}`);
}

export function assetUrl(episodeId: number, providerId: string, quality: string, src: string): string {
  const exp = Math.floor(Date.now() / 1000) + STREAM_TTL_SECONDS;
  const params = new URLSearchParams({
    e: String(episodeId),
    p: providerId,
    q: quality,
    src: Buffer.from(src, "utf8").toString("base64url"),
    exp: String(exp),
    sig: assetSignature(episodeId, providerId, quality, src, exp)
  });
  return `${env.APP_ORIGIN.replace(/\/$/, "")}/api/streams/asset?${params.toString()}`;
}

export function verifyAssetQuery(query: Record<string, unknown>): string | null {
  const episodeId = Number(query.e);
  const providerId = typeof query.p === "string" ? query.p : "";
  const quality = typeof query.q === "string" ? query.q : "";
  const srcEncoded = typeof query.src === "string" ? query.src : "";
  const exp = Number(query.exp);
  const sig = typeof query.sig === "string" ? query.sig : "";
  if (!Number.isInteger(episodeId) || !providerId || !quality || !srcEncoded || !Number.isFinite(exp) || !sig) return null;
  if (exp < Math.floor(Date.now() / 1000)) return null;
  let src: string;
  try {
    src = Buffer.from(srcEncoded, "base64url").toString("utf8");
  } catch {
    return null;
  }
  if (!/^https?:\/\//i.test(src)) return null;
  const expected = Buffer.from(assetSignature(episodeId, providerId, quality, src, exp));
  const provided = Buffer.from(sig);
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) return null;
  return src;
}

function markerFor(chapters: ChapterDTO[], kind: "intro" | "credits"): MarkerDTO | null {
  const chapter = chapters.find((entry) => entry.kind === kind);
  if (!chapter) return null;
  return { start: chapter.startSec, end: chapter.endSec ?? chapter.startSec + 90 };
}

export interface ResolveStreamOptions {
  audio?: "SUB" | "DUB";
}

interface StreamCacheEntry {
  value: StreamResponseDTO;
  expiresAt: number;
}

const streamCache = new Map<string, StreamCacheEntry>();
const STREAM_CACHE_MS = 20_000;

/** Drops memoised stream resolutions (called when providers or media change). */
export function invalidateStreamCache(): void {
  streamCache.clear();
}

export async function resolveEpisodeStream(episodeId: number, options: ResolveStreamOptions = {}): Promise<StreamResponseDTO> {
  const requestedAudio: "SUB" | "DUB" = options.audio === "DUB" ? "DUB" : "SUB";
  const cacheKey = `${episodeId}:${requestedAudio}`;
  const cached = streamCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const episode = await prisma.episode.findUnique({
    where: { id: episodeId },
    include: {
      anime: { select: { id: true, slug: true, title: true } },
      season: { select: { number: true } },
      subtitles: true,
      chapters: { orderBy: { startSec: "asc" } },
      variants: {
        where: { status: "READY" },
        include: { provider: true }
      }
    }
  });
  if (!episode) throw fail.notFound("Episode not found", "episode_not_found");

  const usable = episode.variants.filter((variant) => variant.provider.enabled);
  const availableAudio = Array.from(new Set(usable.map((variant) => variant.audioMode))).sort() as ("SUB" | "DUB")[];
  if (usable.length === 0) {
    throw fail.conflict(
      "This episode has no playable source yet. Pick another episode or try again shortly.",
      "no_source"
    );
  }

  // Pick the requested track, or the closest available one. A missing dub falls
  // back to the original audio instead of failing the whole episode.
  const audioFallback = !availableAudio.includes(requestedAudio);
  const effectiveAudio: "SUB" | "DUB" = audioFallback ? (availableAudio[0] ?? "SUB") : requestedAudio;
  const selectedVariants = usable.filter((variant) => variant.audioMode === effectiveAudio);

  const registry = await providerRegistry();
  const byProvider = new Map<string, typeof selectedVariants>();
  for (const variant of selectedVariants) {
    if (!registry.has(variant.providerId)) continue;
    const list = byProvider.get(variant.providerId) ?? [];
    list.push(variant);
    byProvider.set(variant.providerId, list);
  }

  const orderedProviders = [...byProvider.entries()].sort((a, b) => {
    const rank = (kind: string) => (kind === "DEMO" ? 0 : kind === "OWNED_MEDIA" ? 1 : 2);
    return rank(a[1][0]!.provider.kind) - rank(b[1][0]!.provider.kind) || b[1].length - a[1].length;
  });

  let lastError: string | null = null;
  for (const [providerId, variants] of orderedProviders) {
    const provider = registry.get(providerId);
    if (!provider) continue;
    const ref = variants[0]!.hlsPath;
    try {
      const resolved = await provider.resolveStream(ref, {
        audioMode: effectiveAudio,
        seasonNumber: episode.season.number,
        episodeNumber: episode.number,
        slug: episode.anime.slug
      });
      const chapters = chaptersFromRows(episode.chapters);
      const subtitles: SubtitleDTO[] =
        episode.subtitles.length > 0
          ? episode.subtitles.map((track) => ({
              label: track.label,
              lang: track.lang,
              src: track.src,
              default: track.isDefault,
              kind: track.kind
            }))
          : resolved.subtitles.map((track) => ({
              label: track.label,
              lang: track.lang,
              src: track.src,
              default: track.default ?? false,
              kind: track.kind ?? "subtitles"
            }));

      const variantsOut: StreamVariantDTO[] = resolved.variants.map((variant) => ({
        quality: variant.quality,
        bandwidth: variant.bandwidth,
        url: assetUrl(episode.id, providerId, variant.quality, variant.hlsPath)
      }));

      const response: StreamResponseDTO = {
        episodeId: episode.id,
        provider: providerId,
        external: resolved.external,
        embedUrl: resolved.embedUrl ?? null,
        audioMode: effectiveAudio,
        requestedAudio,
        audioFallback,
        availableAudio,
        variants: variantsOut,
        subtitles,
        chapters,
        intro: markerFor(chapters, "intro"),
        outro: markerFor(chapters, "credits"),
        expiresAt: new Date(Date.now() + STREAM_TTL_SECONDS * 1000).toISOString()
      };
      if (streamCache.size > 500) streamCache.clear();
      streamCache.set(cacheKey, { value: response, expiresAt: Date.now() + STREAM_CACHE_MS });
      return response;
    } catch (error) {
      lastError = (error as Error).message;
    }
  }

  throw fail.unavailable(
    lastError ? `The source for this episode is offline (${lastError}). Try again shortly.` : "No provider could resolve this episode",
    "source_unavailable"
  );
}
