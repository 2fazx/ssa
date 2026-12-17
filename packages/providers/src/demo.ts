import type {
  ProviderAnime,
  ProviderContext,
  ProviderEpisode,
  ProviderStream,
  SourceProvider
} from "./types";

export interface DemoStream {
  key: string;
  title: string;
  master: string;
  license: string;
}

/**
 * Public-domain Blender open movies served as multi-bitrate HLS test streams.
 * These back the seeded demo catalog so the product is playable out of the box.
 */
export const DEMO_STREAMS: DemoStream[] = [
  {
    key: "big-buck-bunny",
    title: "Big Buck Bunny",
    master: "https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8",
    license: "CC BY 3.0 — Blender Foundation"
  },
  {
    key: "sintel",
    title: "Sintel",
    master: "https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8",
    license: "CC BY 3.0 — Blender Foundation"
  }
];

export const DEMO_SUBTITLES = [
  { label: "English", lang: "en", src: "/demo-subs/ssa-sample-en.vtt", default: true, kind: "subtitles" },
  { label: "Español", lang: "es", src: "/demo-subs/ssa-sample-es.vtt", default: false, kind: "subtitles" }
];

export const DEMO_SEASONS = 2;
export const DEMO_EPISODES_PER_SEASON = 12;

export function demoRef(slug: string, seasonNumber: number, episodeNumber: number, streamKey?: string): string {
  const base = `demo:${streamKey ?? slug}:${slug}:s${seasonNumber}:e${episodeNumber}`;
  return base;
}

export function streamForSlug(slug: string): DemoStream {
  let hash = 0;
  for (const ch of slug) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return DEMO_STREAMS[hash % DEMO_STREAMS.length]!;
}

export class DemoProvider implements SourceProvider {
  readonly id: string;
  readonly label = "SSA Demo Library";
  readonly kind = "DEMO" as const;
  readonly capabilities = { search: true, episodes: true, streams: true, subtitles: true, external: false };
  private readonly streams: DemoStream[];

  constructor(streams: DemoStream[] = DEMO_STREAMS, id = "demo") {
    this.streams = streams;
    this.id = id;
  }

  async search(query: string): Promise<ProviderAnime[]> {
    const needle = query.trim().toLowerCase();
    return this.streams
      .filter((stream) => !needle || stream.title.toLowerCase().includes(needle) || stream.key.includes(needle))
      .map((stream) => ({
        ref: `demo:${stream.key}:${stream.key}`,
        slug: stream.key,
        title: stream.title
      }));
  }

  async getEpisodes(animeRef: string): Promise<ProviderEpisode[]> {
    const parts = animeRef.split(":");
    const streamKey = parts[1] ?? this.streams[0]!.key;
    const slug = parts[2] ?? streamKey;
    const stream = this.streams.find((entry) => entry.key === streamKey) ?? this.streams[0]!;
    const episodes: ProviderEpisode[] = [];
    for (let season = 1; season <= DEMO_SEASONS; season += 1) {
      for (let number = 1; number <= DEMO_EPISODES_PER_SEASON; number += 1) {
        episodes.push({
          ref: `demo:${stream.key}:${slug}:s${season}:e${number}`,
          number,
          seasonNumber: season,
          title: `${stream.title} — Episode ${(season - 1) * DEMO_EPISODES_PER_SEASON + number}`,
          durationSec: 0,
          audioMode: "SUB"
        });
      }
    }
    return episodes;
  }

  async resolveStream(episodeRef: string, context?: ProviderContext): Promise<ProviderStream> {
    const parts = episodeRef.split(":");
    const streamKey = parts[1];
    const slug = parts[2];
    const known = new Set(this.streams.map((entry) => entry.key));
    // Catalog titles without a pinned stream key hash onto one of the demo
    // masters; an explicit ref to an unknown key still fails.
    const fallback = streamKey && !known.has(streamKey) && streamKey === slug ? streamForSlug(slug) : null;
    const stream = this.streams.find((entry) => entry.key === streamKey) ?? (fallback && known.has(fallback.key) ? fallback : null);
    if (!stream) throw new Error(`Unknown demo stream "${streamKey ?? ""}"`);
    void context;
    return {
      providerId: this.id,
      external: false,
      embedUrl: null,
      variants: [{ quality: "auto", bandwidth: 0, hlsPath: stream.master }],
      subtitles: DEMO_SUBTITLES
    };
  }

  async healthCheck(): Promise<boolean> {
    try {
      const response = await fetch(this.streams[0]!.master, { method: "HEAD" });
      return response.ok;
    } catch {
      return false;
    }
  }
}
