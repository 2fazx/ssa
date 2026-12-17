import {
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  S3Client,
  type S3ClientConfig
} from "@aws-sdk/client-s3";
import type {
  ProviderAnime,
  ProviderEpisode,
  ProviderStream,
  ProviderSubtitle,
  ProviderStreamVariant,
  SourceProvider
} from "./types";

export interface OwnedMediaConfig {
  endpoint: string;
  region: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
  publicUrl: string;
  forcePathStyle: boolean;
  mediaPrefix?: string;
}

export interface EpisodeManifest {
  variants: { quality: string; bandwidth: number; key: string }[];
  subtitles: { label: string; lang: string; key: string; default?: boolean; kind?: string }[];
  durationSec?: number;
}

export function ownedConfigFromEnv(env: Record<string, string | undefined>): OwnedMediaConfig {
  const production = env.NODE_ENV === "production";
  const accessKey = env.S3_ACCESS_KEY;
  const secretKey = env.S3_SECRET_KEY; // gitleaks:allow — env reference, not a credential literal
  if (production && (!accessKey || !secretKey || accessKey === "ssa-minio" || secretKey === "ssa-minio-secret")) {
    throw new Error("S3_ACCESS_KEY and S3_SECRET_KEY must be set to non-default values in production");
  }
  return {
    endpoint: env.S3_ENDPOINT ?? "http://localhost:9000",
    region: env.S3_REGION ?? "us-east-1",
    bucket: env.S3_BUCKET ?? "ssa-media",
    accessKey: accessKey ?? "ssa-minio",
    secretKey: secretKey ?? "ssa-minio-secret",
    publicUrl: (env.S3_PUBLIC_URL ?? "http://localhost:9000/ssa-media").replace(/\/$/, ""),
    forcePathStyle: (env.S3_FORCE_PATH_STYLE ?? "true") !== "false",
    mediaPrefix: "media/"
  };
}

export function s3ClientFromConfig(config: OwnedMediaConfig): S3Client {
  const options: S3ClientConfig = {
    endpoint: config.endpoint,
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    credentials: { accessKeyId: config.accessKey, secretAccessKey: config.secretKey }
  };
  return new S3Client(options);
}

async function readBody(body: unknown): Promise<string> {
  if (!body) return "";
  const candidate = body as { transformToString?: () => Promise<string> };
  if (typeof candidate.transformToString === "function") return candidate.transformToString();
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Serves HLS packaged from the configured S3/MinIO bucket. The transcode worker
 * writes `media/{slug}/s{season}/e{episode}/manifest.json` plus master and
 * variant playlists; this provider discovers manifests and resolves them.
 */
export class OwnedMediaProvider implements SourceProvider {
  readonly id: string;
  readonly label = "Owned Media";
  readonly kind = "OWNED_MEDIA" as const;
  readonly capabilities = { search: true, episodes: true, streams: true, subtitles: true, external: false };
  private readonly config: OwnedMediaConfig;
  private readonly client: S3Client;
  private readonly prefix: string;

  constructor(config: OwnedMediaConfig, id = "owned-media", client?: S3Client) {
    this.id = id;
    this.config = config;
    this.client = client ?? s3ClientFromConfig(config);
    this.prefix = config.mediaPrefix ?? "media/";
  }

  private publicUrl(key: string): string {
    return `${this.config.publicUrl}/${key.replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/")}`;
  }

  private async getManifest(key: string): Promise<EpisodeManifest> {
    const response = await this.client.send(new GetObjectCommand({ Bucket: this.config.bucket, Key: key }));
    const text = await readBody(response.Body);
    const parsed = JSON.parse(text) as Partial<EpisodeManifest>;
    if (!parsed || !Array.isArray(parsed.variants)) throw new Error(`Malformed manifest at ${key}`);
    return {
      variants: parsed.variants.filter((variant) => variant && typeof variant.key === "string"),
      subtitles: Array.isArray(parsed.subtitles) ? parsed.subtitles.filter((entry) => entry && typeof entry.key === "string") : [],
      durationSec: parsed.durationSec
    };
  }

  async search(query: string): Promise<ProviderAnime[]> {
    const needle = query.trim().toLowerCase();
    const response = await this.client.send(
      new ListObjectsV2Command({ Bucket: this.config.bucket, Prefix: this.prefix, Delimiter: "/", MaxKeys: 1000 })
    );
    const prefixes = response.CommonPrefixes ?? [];
    const out: ProviderAnime[] = [];
    for (const entry of prefixes) {
      const slug = (entry.Prefix ?? "").slice(this.prefix.length).replace(/\/$/, "");
      if (!slug) continue;
      const title = slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
      if (needle && !title.toLowerCase().includes(needle) && !slug.includes(needle)) continue;
      out.push({ ref: `media:${slug}`, slug, title });
    }
    return out.slice(0, 50);
  }

  async getEpisodes(animeRef: string): Promise<ProviderEpisode[]> {
    const slug = animeRef.replace(/^media:/, "");
    const prefix = `${this.prefix}${slug}/`;
    const out: ProviderEpisode[] = [];
    let token: string | undefined;
    for (let page = 0; page < 5; page += 1) {
      const response = await this.client.send(
        new ListObjectsV2Command({ Bucket: this.config.bucket, Prefix: prefix, ContinuationToken: token, MaxKeys: 1000 })
      );
      for (const item of response.Contents ?? []) {
        const key = item.Key ?? "";
        const match = /\/s(\d+)\/e(\d+)\/manifest\.json$/.exec(key);
        if (!match) continue;
        const seasonNumber = Number(match[1]);
        const number = Number(match[2]);
        out.push({
          ref: key,
          number,
          seasonNumber,
          title: `Episode ${number}`,
          audioMode: "SUB"
        });
      }
      if (!response.IsTruncated) break;
      token = response.NextContinuationToken;
    }
    return out.sort((a, b) => a.seasonNumber - b.seasonNumber || a.number - b.number);
  }

  async resolveStream(episodeRef: string): Promise<ProviderStream> {
    const manifest = await this.getManifest(episodeRef);
    const variants: ProviderStreamVariant[] = manifest.variants.map((variant) => ({
      quality: variant.quality,
      bandwidth: variant.bandwidth ?? 0,
      hlsPath: this.publicUrl(variant.key)
    }));
    const subtitles: ProviderSubtitle[] = manifest.subtitles.map((entry) => ({
      label: entry.label,
      lang: entry.lang,
      src: this.publicUrl(entry.key),
      default: entry.default ?? false,
      kind: entry.kind ?? "subtitles"
    }));
    if (variants.length === 0) throw new Error(`Manifest ${episodeRef} has no playable variants`);
    return { providerId: this.id, external: false, embedUrl: null, variants, subtitles };
  }

  async healthCheck(): Promise<boolean> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.config.bucket }));
      return true;
    } catch {
      return false;
    }
  }
}

export { readBody as readS3Body };
