export type ProviderKind = "DEMO" | "OWNED_MEDIA" | "EXTERNAL";

export interface ProviderCapabilities {
  search: boolean;
  episodes: boolean;
  streams: boolean;
  subtitles: boolean;
  external: boolean;
}

export interface ProviderAnime {
  ref: string;
  slug: string;
  title: string;
  synopsis?: string;
}

export interface ProviderEpisode {
  ref: string;
  number: number;
  seasonNumber: number;
  title: string;
  durationSec?: number;
  thumb?: string | null;
  audioMode?: "SUB" | "DUB";
}

export interface ProviderStreamVariant {
  quality: string;
  bandwidth: number;
  hlsPath: string;
}

export interface ProviderSubtitle {
  label: string;
  lang: string;
  src: string;
  default?: boolean;
  kind?: string;
}

export interface ProviderStream {
  providerId: string;
  external: boolean;
  embedUrl?: string | null;
  variants: ProviderStreamVariant[];
  subtitles: ProviderSubtitle[];
}

export interface ProviderContext {
  seasonNumber?: number;
  episodeNumber?: number;
  audioMode?: "SUB" | "DUB";
  slug?: string;
}

/**
 * Source provider contract (§11). Adding a provider = one file that implements
 * this interface + one config entry in ProviderSource.
 */
export interface SourceProvider {
  readonly id: string;
  readonly label: string;
  readonly kind: ProviderKind;
  readonly capabilities: ProviderCapabilities;
  search(query: string): Promise<ProviderAnime[]>;
  getEpisodes(animeRef: string): Promise<ProviderEpisode[]>;
  resolveStream(episodeRef: string, context?: ProviderContext): Promise<ProviderStream>;
  healthCheck(): Promise<boolean>;
}
