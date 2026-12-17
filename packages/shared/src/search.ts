import type { AnimeCardDTO, AudioMode, AiringStatus, SeasonName, SortKey } from "./types";

export interface SearchFilters {
  q?: string;
  genres?: string[];
  season?: SeasonName;
  year?: number;
  studio?: string;
  status?: AiringStatus;
  audio?: AudioMode;
  sort?: SortKey;
  page?: number;
  perPage?: number;
  /** Kids profiles restrict results to titles at or below this age rating. */
  maxAgeRating?: number | null;
}

export interface MeiliHit {
  id: number;
  slug: string;
  title: string;
  altTitles?: string[];
  seasonRank?: number;
  poster: string;
  banner: string;
  year: number;
  season: SeasonName;
  status: AiringStatus;
  ratingAvg: number;
  ageRating: string;
  ageRatingRank?: number;
  episodeCount: number;
  audioModes: AudioMode[];
  genres: string[];
  popularity: number;
  studio?: string | null;
}

export const MEILI_SORT: Record<SortKey, string[]> = {
  popular: ["popularity:desc", "ratingAvg:desc"],
  newest: ["year:desc", "seasonRank:desc"],
  rating: ["ratingAvg:desc", "popularity:desc"],
  az: ["title:asc"]
};

/** Collapse whitespace and cap length. Returns null for an empty query. */
export function normalizeSearchQuery(input: string | null | undefined): string | null {
  if (!input) return null;
  const cleaned = input.replace(/\s+/g, " ").trim().slice(0, 120);
  return cleaned.length > 0 ? cleaned : null;
}

/** Build the Meilisearch filter expression from validated filters. */
export function buildSearchFilters(filters: SearchFilters): string[] {
  const out: string[] = [];
  if (filters.genres && filters.genres.length > 0) {
    const genres = filters.genres.map((genre) => `genres = ${JSON.stringify(genre)}`);
    out.push(genres.length === 1 ? genres[0]! : `(${genres.join(" OR ")})`);
  }
  if (filters.season) out.push(`season = ${JSON.stringify(filters.season)}`);
  if (typeof filters.year === "number") out.push(`year = ${filters.year}`);
  if (filters.studio) out.push(`studio = ${JSON.stringify(filters.studio)}`);
  if (filters.status) out.push(`status = ${JSON.stringify(filters.status)}`);
  if (filters.audio) out.push(`audioModes = ${JSON.stringify(filters.audio)}`);
  if (typeof filters.maxAgeRating === "number") out.push(`ageRatingRank <= ${filters.maxAgeRating}`);
  return out;
}

/** Map a Meilisearch document to the public card shape. */
export function mapMeiliHit(hit: MeiliHit): AnimeCardDTO {
  return {
    id: hit.id,
    slug: hit.slug,
    title: hit.title,
    poster: hit.poster,
    banner: hit.banner,
    year: hit.year,
    season: hit.season,
    status: hit.status,
    ratingAvg: hit.ratingAvg,
    ageRating: hit.ageRating,
    episodeCount: hit.episodeCount,
    audioModes: Array.isArray(hit.audioModes) ? hit.audioModes : [],
    genres: Array.isArray(hit.genres) ? hit.genres : [],
    popularity: hit.popularity ?? 0
  };
}

/** Map an age label to a numeric rank used for kids filtering. Unknown labels count as teen. */
export function ageRatingRank(label: string): number {
  const normalized = label.trim().toUpperCase().replace(/\s+/g, "");
  if (normalized === "G" || normalized === "ALL" || normalized === "ALLAGES") return 0;
  if (normalized === "PG" || normalized === "G") return 7;
  if (normalized === "PG-13" || normalized === "PG13" || normalized === "TEEN" || normalized === "13+") return 13;
  if (normalized === "R" || normalized === "R17+" || normalized === "17+" || normalized === "MATURE" || normalized === "18+") return 17;
  if (normalized === "R18+" || normalized === "RX" || normalized === "ADULT") return 18;
  return 13;
}

/** Sort key used when Meilisearch is unavailable: SQL ordering clause. */
export function sqlOrderForSort(sort: SortKey | undefined): { field: "popularity" | "year" | "ratingAvg" | "title"; direction: "asc" | "desc" } {
  switch (sort) {
    case "newest":
      return { field: "year", direction: "desc" };
    case "rating":
      return { field: "ratingAvg", direction: "desc" };
    case "az":
      return { field: "title", direction: "asc" };
    case "popular":
    default:
      return { field: "popularity", direction: "desc" };
  }
}

/** Parse "1,2,5-7" episode ranges into a sorted set of numbers. */
export function parseEpisodeRanges(spec: string): number[] {
  const out = new Set<number>();
  for (const part of spec.split(",")) {
    const piece = part.trim();
    if (!piece) continue;
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(piece);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      if (start > end) continue;
      for (let n = start; n <= end && n - start < 5000; n += 1) out.add(n);
      continue;
    }
    if (/^\d+$/.test(piece)) out.add(Number(piece));
  }
  return [...out].sort((a, b) => a - b);
}
