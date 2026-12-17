import type { FastifyInstance } from "fastify";
import type { Prisma } from "@prisma/client";
import {
  adminAnimeSchema,
  adminAnimeUpdateSchema,
  adminEpisodeSchema,
  adminEpisodeUpdateSchema,
  adminFlagSchema,
  adminMediaSchema,
  adminPresignSchema,
  adminProviderUpdateSchema,
  adminRoleSchema,
  adminSeasonSchema,
  chapterInputSchema,
  animeQuerySchema,
  UPLOAD_RULES
} from "@ssa/shared";
import { prisma } from "../db";
import { fail } from "../errors";
import { requireAdmin } from "../auth";
import { parseInput, positiveIntParam, safeFilename } from "../lib/http";
import { animeCard, animeDetail, ANIME_INCLUDE, parseChapters } from "../lib/format";
import { browseAnime } from "../services/catalog";
import { removeAnimeFromIndex, syncAnime } from "../meili";
import { invalidateProviderRegistry, providerRegistry } from "../lib/providers";
import { invalidateStreamCache } from "../services/stream";
import { presignUpload, publicUrlFor } from "../storage";
import { enqueue, QUEUE_TRANSCODE } from "../queue";
import { invalidateHomeCache } from "../services/home";

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

async function audit(userId: string, action: string, entity: string, entityId: string | null, meta: Record<string, unknown> = {}) {
  await prisma.auditLog.create({ data: { userId, action, entity, entityId, meta: meta as Prisma.InputJsonValue } });
}

const SECRET_KEY_RE = /(secret|token|password|passphrase|api[-_]?key|access[-_]?key|private[-_]?key|credential|authorization|auth[-_]?key)/i;
const CONFIG_MASK = "••••••••";

/** Never send provider secrets to the admin browser; show a mask instead. */
function maskProviderConfig(config: unknown): Record<string, unknown> {
  if (!config || typeof config !== "object" || Array.isArray(config)) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config as Record<string, unknown>)) {
    if (SECRET_KEY_RE.test(key) && typeof value === "string" && value.length > 0) {
      out[key] = CONFIG_MASK;
    } else {
      out[key] = value;
    }
  }
  return out;
}

/** Unchanged masked fields keep their stored secret instead of overwriting it with dots. */
function mergeProviderConfig(existing: unknown, incoming: unknown): Record<string, unknown> {
  if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) return {};
  const previous = existing && typeof existing === "object" && !Array.isArray(existing)
    ? (existing as Record<string, unknown>)
    : {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(incoming as Record<string, unknown>)) {
    if (value === CONFIG_MASK && key in previous) {
      out[key] = previous[key];
    } else if (SECRET_KEY_RE.test(key) && typeof value === "string" && value.trim() === "") {
      // Blank secret field means "clear this value".
      out[key] = "";
    } else {
      out[key] = value;
    }
  }
  return out;
}

async function resolveGenres(names: string[]) {
  const unique = [...new Set(names.map((name) => name.trim()).filter(Boolean))].slice(0, 12);
  const ids: number[] = [];
  for (const name of unique) {
    const slug = slugify(name);
    if (!slug) continue;
    const genre = await prisma.genre.upsert({
      where: { slug },
      update: { name },
      create: { name, slug }
    });
    ids.push(genre.id);
  }
  return ids;
}

async function resolveStudio(name: string | undefined) {
  if (!name) return null;
  const slug = slugify(name);
  if (!slug) return null;
  return prisma.studio.upsert({ where: { slug }, update: { name }, create: { name, slug } });
}

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  app.addHook("preHandler", async (request) => {
    if (request.url.startsWith("/api/admin")) await requireAdmin(request);
  });

  app.get("/admin/stats", async (request) => {
    await requireAdmin(request);
    const [anime, episodes, users, profiles, variants, processing, failed, watchAgg] = await Promise.all([
      prisma.anime.count(),
      prisma.episode.count(),
      prisma.user.count(),
      prisma.profile.count(),
      prisma.streamVariant.count(),
      prisma.streamVariant.count({ where: { status: "PROCESSING" } }),
      prisma.streamVariant.count({ where: { status: "FAILED" } }),
      prisma.watchProgress.aggregate({ _sum: { positionSec: true } })
    ]);
    return {
      anime,
      episodes,
      users,
      profiles,
      variants,
      processing,
      failed,
      watchMinutes: Math.round((watchAgg._sum.positionSec ?? 0) / 60)
    };
  });

  app.get("/admin/anime", async (request) => {
    const query = parseInput(animeQuerySchema, request.query);
    return browseAnime({ ...query, perPage: 50 }, null);
  });

  app.get("/admin/anime/:id", async (request) => {
    const id = positiveIntParam((request.params as { id: string }).id, "anime id");
    if (!Number.isInteger(id)) throw fail.badRequest("Invalid id", "invalid_id");
    const anime = await prisma.anime.findUnique({
      where: { id },
      include: {
        ...ANIME_INCLUDE,
        seasons: {
          orderBy: { number: "asc" },
          include: {
            episodes: {
              orderBy: { number: "asc" },
              include: {
                season: { select: { number: true } },
                chapters: { orderBy: { startSec: "asc" } },
                variants: { orderBy: { quality: "asc" } }
              }
            }
          }
        }
      }
    });
    if (!anime) throw fail.notFound("Title not found", "anime_not_found");
    const detail = animeDetail({ ...anime, related: [] }, null);
    return {
      anime: {
        ...detail,
        seasons: anime.seasons.map((season) => ({
          id: season.id,
          number: season.number,
          title: season.title,
          synopsis: season.synopsis,
          episodes: season.episodes.map((episode) => ({
            id: episode.id,
            animeId: episode.animeId,
            seasonId: episode.seasonId,
            seasonNumber: season.number,
            number: episode.number,
            title: episode.title,
            synopsis: episode.synopsis,
            durationSec: episode.durationSec,
            thumb: episode.thumb,
            airDate: episode.airDate ? episode.airDate.toISOString() : null,
            arc: episode.arc,
            isFiller: episode.isFiller,
            audioMode: episode.audioMode,
            chapters: parseChapters(episode.chaptersJson),
            progress: null,
            variants: episode.variants.map((variant) => ({
              id: variant.id,
              quality: variant.quality,
              bandwidth: variant.bandwidth,
              status: variant.status,
              providerId: variant.providerId,
              hlsPath: variant.hlsPath
            }))
          }))
        }))
      }
    };
  });

  app.post("/admin/anime", async (request, reply) => {
    const admin = await requireAdmin(request);
    const input = parseInput(adminAnimeSchema, request.body);
    const studio = await resolveStudio(input.studioName);
    const genreIds = await resolveGenres(input.genres);
    const anime = await prisma.anime.create({
      data: {
        slug: input.slug,
        title: input.title,
        altTitlesJson: input.altTitles,
        synopsis: input.synopsis,
        poster: input.poster,
        banner: input.banner,
        year: input.year,
        season: input.season,
        status: input.status,
        ratingAvg: input.ratingAvg,
        ageRating: input.ageRating,
        audioModes: input.audioModes,
        popularity: input.popularity,
        studioId: studio?.id ?? null,
        genres: { create: genreIds.map((genreId) => ({ genreId })) }
      },
      include: ANIME_INCLUDE
    });
    await Promise.all([syncAnime(anime.id), invalidateHomeCache(), audit(admin.id, "create", "anime", String(anime.id), { title: anime.title })]);
    reply.status(201);
    return { anime: animeCard(anime) };
  });

  app.patch("/admin/anime/:id", async (request) => {
    const admin = await requireAdmin(request);
    const id = positiveIntParam((request.params as { id: string }).id, "anime id");
    const input = parseInput(adminAnimeUpdateSchema, request.body);
    const existing = await prisma.anime.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw fail.notFound("Title not found", "anime_not_found");
    const data: Prisma.AnimeUpdateInput = {};
    if (input.title !== undefined) data.title = input.title;
    if (input.slug !== undefined) data.slug = input.slug;
    if (input.synopsis !== undefined) data.synopsis = input.synopsis;
    if (input.poster !== undefined) data.poster = input.poster;
    if (input.banner !== undefined) data.banner = input.banner;
    if (input.year !== undefined) data.year = input.year;
    if (input.season !== undefined) data.season = input.season;
    if (input.status !== undefined) data.status = input.status;
    if (input.ratingAvg !== undefined) data.ratingAvg = input.ratingAvg;
    if (input.ageRating !== undefined) data.ageRating = input.ageRating;
    if (input.audioModes !== undefined) data.audioModes = input.audioModes;
    if (input.popularity !== undefined) data.popularity = input.popularity;
    if (input.altTitles !== undefined) data.altTitlesJson = input.altTitles;
    if (input.studioName !== undefined) {
      const studio = await resolveStudio(input.studioName);
      data.studio = studio ? { connect: { id: studio.id } } : { disconnect: true };
    }
    if (input.genres !== undefined) {
      const genreIds = await resolveGenres(input.genres);
      await prisma.animeGenre.deleteMany({ where: { animeId: id } });
      if (genreIds.length > 0) {
        await prisma.animeGenre.createMany({ data: genreIds.map((genreId) => ({ animeId: id, genreId })) });
      }
    }
    const anime = await prisma.anime.update({ where: { id }, data, include: ANIME_INCLUDE });
    await Promise.all([syncAnime(id), invalidateHomeCache(), audit(admin.id, "update", "anime", String(id), { fields: Object.keys(input) })]);
    return { anime: animeCard(anime) };
  });

  app.delete("/admin/anime/:id", async (request) => {
    const admin = await requireAdmin(request);
    const id = positiveIntParam((request.params as { id: string }).id, "anime id");
    const existing = await prisma.anime.findUnique({ where: { id }, select: { title: true } });
    if (!existing) throw fail.notFound("Title not found", "anime_not_found");
    await prisma.anime.delete({ where: { id } });
    await Promise.all([removeAnimeFromIndex(id), invalidateHomeCache(), audit(admin.id, "delete", "anime", String(id), { title: existing.title })]);
    return { ok: true };
  });

  app.post("/admin/anime/:animeId/seasons", async (request, reply) => {
    const admin = await requireAdmin(request);
    const animeId = positiveIntParam((request.params as { animeId: string }).animeId, "anime id");
    const input = parseInput(adminSeasonSchema, request.body);
    const anime = await prisma.anime.findUnique({ where: { id: animeId }, select: { id: true } });
    if (!anime) throw fail.notFound("Title not found", "anime_not_found");
    const season = await prisma.season.create({
      data: { animeId, number: input.number, title: input.title, synopsis: input.synopsis ?? null }
    });
    await audit(admin.id, "create", "season", String(season.id), { animeId, number: season.number });
    reply.status(201);
    return { season: { id: season.id, number: season.number, title: season.title } };
  });

  app.post("/admin/anime/:animeId/episodes", async (request, reply) => {
    const admin = await requireAdmin(request);
    const animeId = positiveIntParam((request.params as { animeId: string }).animeId, "anime id");
    const input = parseInput(adminEpisodeSchema, request.body);
    const season = await prisma.season.findFirst({ where: { id: input.seasonId, animeId } });
    if (!season) throw fail.badRequest("Season does not belong to that title", "season_mismatch");
    const episode = await prisma.episode.create({
      data: {
        animeId,
        seasonId: input.seasonId,
        number: input.number,
        title: input.title,
        synopsis: input.synopsis,
        durationSec: input.durationSec,
        thumb: input.thumb ?? null,
        airDate: input.airDate ? new Date(input.airDate) : null,
        arc: input.arc ?? null,
        isFiller: input.isFiller,
        audioMode: input.audioMode,
        chaptersJson: []
      }
    });
    const count = await prisma.episode.count({ where: { animeId } });
    await prisma.anime.update({ where: { id: animeId }, data: { episodeCount: count } });
    await Promise.all([syncAnime(animeId), invalidateHomeCache(), audit(admin.id, "create", "episode", String(episode.id), { animeId, number: episode.number })]);
    reply.status(201);
    return {
      episode: {
        id: episode.id,
        animeId: episode.animeId,
        seasonId: episode.seasonId,
        seasonNumber: season.number,
        number: episode.number,
        title: episode.title,
        synopsis: episode.synopsis,
        durationSec: episode.durationSec,
        thumb: episode.thumb,
        airDate: episode.airDate ? episode.airDate.toISOString() : null,
        arc: episode.arc,
        isFiller: episode.isFiller,
        audioMode: episode.audioMode,
        chapters: []
      }
    };
  });

  app.patch("/admin/episodes/:id", async (request) => {
    const admin = await requireAdmin(request);
    const id = positiveIntParam((request.params as { id: string }).id, "episode id");
    const input = parseInput(adminEpisodeUpdateSchema, request.body);
    const existing = await prisma.episode.findUnique({ where: { id } });
    if (!existing) throw fail.notFound("Episode not found", "episode_not_found");
    if (input.seasonId !== undefined) {
      const season = await prisma.season.findFirst({ where: { id: input.seasonId, animeId: existing.animeId } });
      if (!season) throw fail.badRequest("Season does not belong to that title", "season_mismatch");
    }
    const episode = await prisma.episode.update({
      where: { id },
      data: {
        seasonId: input.seasonId ?? existing.seasonId,
        number: input.number ?? existing.number,
        title: input.title ?? existing.title,
        synopsis: input.synopsis ?? existing.synopsis,
        durationSec: input.durationSec ?? existing.durationSec,
        thumb: input.thumb === undefined ? existing.thumb : input.thumb,
        airDate: input.airDate === undefined ? existing.airDate : input.airDate ? new Date(input.airDate) : null,
        arc: input.arc === undefined ? existing.arc : input.arc,
        isFiller: input.isFiller ?? existing.isFiller,
        audioMode: input.audioMode ?? existing.audioMode
      },
      include: { season: { select: { number: true } }, chapters: { orderBy: { startSec: "asc" } } }
    });
    await audit(admin.id, "update", "episode", String(id), { fields: Object.keys(input) });
    return {
      episode: {
        id: episode.id,
        animeId: episode.animeId,
        seasonId: episode.seasonId,
        seasonNumber: episode.season.number,
        number: episode.number,
        title: episode.title,
        synopsis: episode.synopsis,
        durationSec: episode.durationSec,
        thumb: episode.thumb,
        airDate: episode.airDate ? episode.airDate.toISOString() : null,
        arc: episode.arc,
        isFiller: episode.isFiller,
        audioMode: episode.audioMode,
        chapters: episode.chapters.map((chapter) => ({
          kind: chapter.kind,
          title: chapter.title,
          startSec: chapter.startSec,
          endSec: chapter.endSec
        }))
      }
    };
  });

  app.delete("/admin/episodes/:id", async (request) => {
    const admin = await requireAdmin(request);
    const id = Number((request.params as { id: string }).id);
    const existing = await prisma.episode.findUnique({ where: { id }, select: { animeId: true } });
    if (!existing) throw fail.notFound("Episode not found", "episode_not_found");
    await prisma.episode.delete({ where: { id } });
    const count = await prisma.episode.count({ where: { animeId: existing.animeId } });
    await prisma.anime.update({ where: { id: existing.animeId }, data: { episodeCount: count } });
    await Promise.all([syncAnime(existing.animeId), invalidateHomeCache(), audit(admin.id, "delete", "episode", String(id))]);
    return { ok: true };
  });

  app.put("/admin/episodes/:id/chapters", async (request) => {
    const admin = await requireAdmin(request);
    const id = positiveIntParam((request.params as { id: string }).id, "episode id");
    const body = (request.body ?? {}) as { chapters?: unknown };
    if (!Array.isArray(body.chapters)) throw fail.badRequest("chapters must be an array", "invalid_chapters");
    const chapters = body.chapters.slice(0, 50).map((entry) => parseInput(chapterInputSchema, entry));
    const episode = await prisma.episode.findUnique({ where: { id }, select: { id: true } });
    if (!episode) throw fail.notFound("Episode not found", "episode_not_found");
    await prisma.$transaction([
      prisma.chapter.deleteMany({ where: { episodeId: id } }),
      prisma.chapter.createMany({
        data: chapters.map((chapter) => ({
          episodeId: id,
          kind: chapter.kind,
          title: chapter.title,
          startSec: chapter.startSec,
          endSec: chapter.endSec ?? null
        }))
      }),
      prisma.episode.update({ where: { id }, data: { chaptersJson: chapters as unknown as Prisma.InputJsonValue } })
    ]);
    await audit(admin.id, "replace", "chapters", String(id), { count: chapters.length });
    return { chapters };
  });

  app.post("/admin/episodes/:id/media", async (request, reply) => {
    const admin = await requireAdmin(request);
    const id = positiveIntParam((request.params as { id: string }).id, "episode id");
    const input = parseInput(adminMediaSchema, request.body);
    const episode = await prisma.episode.findUnique({ where: { id }, select: { id: true, animeId: true } });
    if (!episode) throw fail.notFound("Episode not found", "episode_not_found");
    const provider = await prisma.providerSource.upsert({
      where: { id: input.providerId },
      update: {},
      create: { id: input.providerId, label: input.providerId, kind: "OWNED_MEDIA", enabled: true, external: false, config: {} }
    });
    const sourceRef = input.storageKey ?? input.sourceUrl ?? "";
    const variant = await prisma.streamVariant.create({
      data: {
        episodeId: id,
        quality: "auto",
        bandwidth: 0,
        hlsPath: sourceRef,
        providerId: provider.id,
        audioMode: input.audioMode,
        status: "PROCESSING"
      }
    });
    const jobId = await enqueue(QUEUE_TRANSCODE, "transcode", {
      episodeId: id,
      animeId: episode.animeId,
      variantId: variant.id,
      sourceUrl: input.sourceUrl ?? null,
      storageKey: input.storageKey ?? null,
      audioMode: input.audioMode
    });
    await audit(admin.id, "queue", "media", String(variant.id), { episodeId: id, jobId });
    reply.status(202);
    return { jobId };
  });

  app.post("/admin/uploads/presign", async (request) => {
    const admin = await requireAdmin(request);
    const input = parseInput(adminPresignSchema, request.body);
    const rules = UPLOAD_RULES[input.kind];
    const contentType = input.contentType.split(";")[0]!.trim().toLowerCase();
    const allowedExtensions = rules.types[contentType];
    if (!allowedExtensions) {
      throw fail.badRequest("That file type is not allowed for upload", "upload_type_not_allowed");
    }
    const lowerName = input.filename.toLowerCase();
    const extension = allowedExtensions.find((candidate) => lowerName.endsWith(candidate));
    if (!extension) {
      throw fail.badRequest("The filename extension does not match the declared file type", "upload_extension_mismatch");
    }
    const folder = input.kind === "artwork" ? "artwork" : "media/uploads";
    const base = safeFilename(input.filename.slice(0, Math.max(1, 120 - extension.length)));
    const key = `${folder}/${Date.now()}-${base}${extension}`;
    // Presigned PUT pins the content type and the byte ceiling.
    const uploadUrl = await presignUpload(key, contentType, rules.maxBytes);
    await audit(admin.id, "presign", "upload", key, { contentType, kind: input.kind, maxBytes: rules.maxBytes });
    return { uploadUrl, publicUrl: publicUrlFor(key), key, method: "PUT", maxBytes: rules.maxBytes };
  });

  app.get("/admin/providers", async () => {
    const providers = await prisma.providerSource.findMany({ orderBy: { createdAt: "asc" } });
    const counts = await prisma.streamVariant.groupBy({ by: ["providerId"], _count: { _all: true } });
    const countMap = new Map(counts.map((entry) => [entry.providerId, entry._count._all]));
    return {
      items: providers.map((provider) => ({
        id: provider.id,
        label: provider.label,
        kind: provider.kind,
        enabled: provider.enabled,
        external: provider.external,
        healthy: provider.healthy,
        lastCheckedAt: provider.lastCheckedAt ? provider.lastCheckedAt.toISOString() : null,
        config: maskProviderConfig(provider.config),
        episodeCount: countMap.get(provider.id) ?? 0
      }))
    };
  });

  app.patch("/admin/providers/:id", async (request) => {
    const admin = await requireAdmin(request);
    const { id } = request.params as { id: string };
    const input = parseInput(adminProviderUpdateSchema, request.body);
    const existing = await prisma.providerSource.findUnique({ where: { id } });
    if (!existing) throw fail.notFound("Provider not found", "provider_not_found");
    const provider = await prisma.providerSource.update({
      where: { id },
      data: {
        label: input.label ?? existing.label,
        enabled: input.enabled ?? existing.enabled,
        external: input.external ?? existing.external,
        config: (input.config ? mergeProviderConfig(existing.config, input.config) : existing.config) as Prisma.InputJsonValue
      }
    });
    invalidateProviderRegistry();
    invalidateStreamCache();
    await audit(admin.id, "update", "provider", id, { enabled: provider.enabled });
    return {
      provider: {
        id: provider.id,
        label: provider.label,
        kind: provider.kind,
        enabled: provider.enabled,
        external: provider.external,
        healthy: provider.healthy,
        lastCheckedAt: provider.lastCheckedAt ? provider.lastCheckedAt.toISOString() : null,
        config: maskProviderConfig(provider.config),
        episodeCount: await prisma.streamVariant.count({ where: { providerId: id } })
      }
    };
  });

  app.post("/admin/providers/:id/check", async (request) => {
    const admin = await requireAdmin(request);
    const { id } = request.params as { id: string };
    const registry = await providerRegistry();
    const provider = registry.get(id);
    let healthy = false;
    try {
      healthy = provider ? await provider.healthCheck() : false;
    } catch {
      healthy = false;
    }
    const row = await prisma.providerSource.update({
      where: { id },
      data: { healthy, lastCheckedAt: new Date() }
    });
    await audit(admin.id, "check", "provider", id, { healthy });
    return {
      provider: {
        id: row.id,
        label: row.label,
        kind: row.kind,
        enabled: row.enabled,
        external: row.external,
        healthy: row.healthy,
        lastCheckedAt: row.lastCheckedAt ? row.lastCheckedAt.toISOString() : null,
        config: maskProviderConfig(row.config),
        episodeCount: await prisma.streamVariant.count({ where: { providerId: id } })
      }
    };
  });

  app.get("/admin/users", async () => {
    const users = await prisma.user.findMany({
      orderBy: { createdAt: "asc" },
      include: { profiles: { select: { id: true, name: true, isKids: true } } }
    });
    const watchCounts = await prisma.watchlistItem.groupBy({ by: ["profileId"], _count: { _all: true } });
    const profileToUser = new Map<string, string>();
    for (const user of users) for (const profile of user.profiles) profileToUser.set(profile.id, user.id);
    const watchByUser = new Map<string, number>();
    for (const row of watchCounts) {
      const userId = profileToUser.get(row.profileId);
      if (!userId) continue;
      watchByUser.set(userId, (watchByUser.get(userId) ?? 0) + row._count._all);
    }
    return {
      items: users.map((user) => ({
        id: user.id,
        email: user.email,
        displayName: user.displayName,
        role: user.role,
        createdAt: user.createdAt.toISOString(),
        profiles: user.profiles.map((profile) => ({ id: profile.id, name: profile.name, isKids: profile.isKids })),
        watchItems: watchByUser.get(user.id) ?? 0
      }))
    };
  });

  app.patch("/admin/users/:id", async (request) => {
    const admin = await requireAdmin(request);
    const { id } = request.params as { id: string };
    const input = parseInput(adminRoleSchema, request.body);
    if (id === admin.id) throw fail.conflict("You cannot change your own role", "self_role");
    const existing = await prisma.user.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw fail.notFound("User not found", "user_not_found");
    await prisma.user.update({ where: { id }, data: { role: input.role } });
    await audit(admin.id, "update", "user", id, { role: input.role });
    return { ok: true };
  });

  app.get("/admin/flags", async () => {
    const flags = await prisma.featureFlag.findMany({ orderBy: { key: "asc" } });
    return { items: flags.map((flag) => ({ key: flag.key, enabled: flag.enabled, description: flag.description })) };
  });

  app.put("/admin/flags/:key", async (request) => {
    const admin = await requireAdmin(request);
    const { key } = request.params as { key: string };
    if (!/^[a-zA-Z][a-zA-Z0-9_.-]{1,60}$/.test(key)) throw fail.badRequest("Invalid flag key", "invalid_key");
    const input = parseInput(adminFlagSchema, request.body);
    const flag = await prisma.featureFlag.upsert({
      where: { key },
      update: { enabled: input.enabled, ...(input.description !== undefined ? { description: input.description } : {}) },
      create: { key, enabled: input.enabled, description: input.description ?? "" }
    });
    await audit(admin.id, "update", "flag", key, { enabled: flag.enabled });
    return { flag: { key: flag.key, enabled: flag.enabled, description: flag.description } };
  });

  app.get("/admin/audit", async (request) => {
    const limitRaw = Number((request.query as Record<string, unknown>).limit ?? 100);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), 200) : 100;
    const logs = await prisma.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
      include: { user: { select: { email: true } } }
    });
    return {
      items: logs.map((log) => ({
        id: log.id,
        action: log.action,
        entity: log.entity,
        entityId: log.entityId,
        meta: (log.meta ?? {}) as Record<string, unknown>,
        createdAt: log.createdAt.toISOString(),
        actor: log.user?.email ?? null
      }))
    };
  });
}
