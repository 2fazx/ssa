import { DemoProvider, DEMO_STREAMS } from "./demo";
import { OwnedMediaProvider, ownedConfigFromEnv, type OwnedMediaConfig } from "./owned";
import { ResilientProvider, type ResilienceOptions } from "./sdk";
import type { ProviderAnime, ProviderEpisode, ProviderStream, SourceProvider } from "./types";

export * from "./types";
export * from "./sdk";
export * from "./demo";
export * from "./owned";

export interface ProviderRow {
  id: string;
  label?: string;
  kind: "DEMO" | "OWNED_MEDIA" | "EXTERNAL";
  config?: Record<string, unknown> | null;
}

/**
 * External embeds are only ever rendered inside a sandboxed iframe with
 * allow-scripts. The provider yields an embed URL from its configured template.
 */
export class ExternalProvider implements SourceProvider {
  readonly id: string;
  readonly label: string;
  readonly kind = "EXTERNAL" as const;
  readonly capabilities = { search: false, episodes: true, streams: true, subtitles: false, external: true };
  private readonly template: string;

  constructor(id: string, label: string, template: string) {
    this.id = id;
    this.label = label;
    this.template = template;
  }

  async search(_query: string): Promise<ProviderAnime[]> {
    return [];
  }

  async getEpisodes(): Promise<ProviderEpisode[]> {
    return [];
  }

  async resolveStream(episodeRef: string): Promise<ProviderStream> {
    if (!this.template.includes("{episode}")) throw new Error("External provider template must contain {episode}");
    const embedUrl = this.template.replaceAll("{episode}", encodeURIComponent(episodeRef));
    return { providerId: this.id, external: true, embedUrl, variants: [], subtitles: [] };
  }

  async healthCheck(): Promise<boolean> {
    return this.template.startsWith("https://");
  }
}

export interface RegistryEnv {
  [key: string]: string | undefined;
}

/** Build a SourceProvider from a ProviderSource row (§11: one config entry). */
export function instantiateProvider(row: ProviderRow, env: RegistryEnv = {}): SourceProvider {
  const config = (row.config ?? {}) as Record<string, unknown>;
  let provider: SourceProvider;
  switch (row.kind) {
    case "DEMO":
      provider = new DemoProvider(DEMO_STREAMS, row.id);
      break;
    case "OWNED_MEDIA": {
      const base = ownedConfigFromEnv(env);
      const merged: OwnedMediaConfig = {
        endpoint: typeof config.endpoint === "string" ? config.endpoint : base.endpoint,
        region: typeof config.region === "string" ? config.region : base.region,
        bucket: typeof config.bucket === "string" ? config.bucket : base.bucket,
        accessKey: typeof config.accessKey === "string" ? config.accessKey : base.accessKey,
        secretKey: typeof config.secretKey === "string" ? config.secretKey : base.secretKey,
        publicUrl: typeof config.publicUrl === "string" ? config.publicUrl.replace(/\/$/, "") : base.publicUrl,
        forcePathStyle: typeof config.forcePathStyle === "boolean" ? config.forcePathStyle : base.forcePathStyle,
        mediaPrefix: typeof config.mediaPrefix === "string" ? config.mediaPrefix : base.mediaPrefix
      };
      provider = new OwnedMediaProvider(merged, row.id);
      break;
    }
    case "EXTERNAL":
      provider = new ExternalProvider(
        row.id,
        typeof row.label === "string" ? row.label : row.id,
        typeof config.embedTemplate === "string" ? config.embedTemplate : ""
      );
      break;
    default:
      throw new Error(`Unsupported provider kind "${String(row.kind)}"`);
  }
  return provider;
}

export function buildRegistry(
  rows: ProviderRow[],
  env: RegistryEnv = {},
  resilience: ResilienceOptions = {}
): Map<string, ResilientProvider> {
  const registry = new Map<string, ResilientProvider>();
  for (const row of rows) {
    registry.set(row.id, new ResilientProvider(instantiateProvider(row, env), resilience));
  }
  return registry;
}

export const PROVIDER_SEEDS: ProviderRow[] = [
  { id: "demo", label: "SSA Demo Library", kind: "DEMO", config: {} },
  { id: "owned-media", label: "Owned Media (S3 / MinIO)", kind: "OWNED_MEDIA", config: {} }
];
