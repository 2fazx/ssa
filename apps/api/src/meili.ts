import { MeiliSearch, type Index } from "meilisearch";
import type { MeiliHit } from "@ssa/shared";
import { env } from "./env";
import { prisma } from "./db";

let client: MeiliSearch | null = null;
let index: Index<MeiliHit> | null = null;
let ready = false;

export function meiliClient(): MeiliSearch {
  if (!client) client = new MeiliSearch({ host: env.MEILI_URL, apiKey: env.MEILI_MASTER_KEY });
  return client;
}

export function animeIndex(): Index<MeiliHit> {
  if (!index) index = meiliClient().index<MeiliHit>(env.MEILI_INDEX);
  return index;
}

export async function ensureIndex(): Promise<boolean> {
  if (ready) return true;
  try {
    const index = animeIndex();
    await meiliClient().createIndex(env.MEILI_INDEX, { primaryKey: "id" }).catch(() => undefined);
    await index.updateSettings({
      searchableAttributes: ["title", "altTitles", "studio", "genres"],
      filterableAttributes: ["genres", "season", "year", "studio", "status", "audioModes", "ageRatingRank", "episodeCount"],
      sortableAttributes: ["popularity", "ratingAvg", "year", "seasonRank", "title"],
      typoTolerance: { enabled: true, minWordSizeForTypos: { oneTypo: 4, twoTypos: 8 } },
      pagination: { maxTotalHits: 10_000 }
    });
    ready = true;
    return true;
  } catch (error) {
    console.warn("[meili] unavailable, falling back to Postgres search:", (error as Error).message);
    return false;
  }
}

export async function syncAnime(id: number): Promise<void> {
  try {
    await ensureIndex();
    const anime = await prisma.anime.findUnique({
      where: { id },
      include: { studio: true, genres: { include: { genre: true } } }
    });
    if (!anime) {
      await animeIndex().deleteDocument(String(id)).catch(() => undefined);
      return;
    }
    const { ageRatingRank } = await import("@ssa/shared");
    const seasonRank = { WINTER: 1, SPRING: 2, SUMMER: 3, FALL: 4 }[anime.season] ?? 0;
    await animeIndex().addDocuments(
      [
        {
          id: anime.id,
          slug: anime.slug,
          title: anime.title,
          altTitles: Array.isArray(anime.altTitlesJson)
            ? (anime.altTitlesJson as unknown[]).filter((entry): entry is string => typeof entry === "string")
            : [],
          poster: anime.poster,
          banner: anime.banner,
          year: anime.year,
          season: anime.season,
          status: anime.status,
          ratingAvg: anime.ratingAvg,
          ageRating: anime.ageRating,
          ageRatingRank: ageRatingRank(anime.ageRating),
          episodeCount: anime.episodeCount,
          audioModes: anime.audioModes,
          genres: anime.genres.map((entry) => entry.genre.name),
          popularity: anime.popularity,
          studio: anime.studio?.name ?? null,
          seasonRank
        }
      ],
      { primaryKey: "id" }
    );
  } catch (error) {
    console.warn("[meili] sync failed:", (error as Error).message);
  }
}

export async function syncAllAnime(): Promise<number> {
  try {
    await ensureIndex();
    const anime = await prisma.anime.findMany({
      include: { studio: true, genres: { include: { genre: true } } }
    });
    const { ageRatingRank } = await import("@ssa/shared");
    const seasonRanks: Record<string, number> = { WINTER: 1, SPRING: 2, SUMMER: 3, FALL: 4 };
    const documents: MeiliHit[] = anime.map((entry) => ({
      id: entry.id,
      slug: entry.slug,
      title: entry.title,
      altTitles: Array.isArray(entry.altTitlesJson)
        ? (entry.altTitlesJson as unknown[]).filter((value): value is string => typeof value === "string")
        : [],
      poster: entry.poster,
      banner: entry.banner,
      year: entry.year,
      season: entry.season,
      status: entry.status,
      ratingAvg: entry.ratingAvg,
      ageRating: entry.ageRating,
      ageRatingRank: ageRatingRank(entry.ageRating),
      episodeCount: entry.episodeCount,
      audioModes: entry.audioModes,
      genres: entry.genres.map((genre) => genre.genre.name),
      popularity: entry.popularity,
      studio: entry.studio?.name ?? null,
      seasonRank: seasonRanks[entry.season] ?? 0
    }));
    if (documents.length > 0) await animeIndex().addDocuments(documents, { primaryKey: "id" });
    return documents.length;
  } catch (error) {
    console.warn("[meili] full sync failed:", (error as Error).message);
    return 0;
  }
}

export async function removeAnimeFromIndex(id: number): Promise<void> {
  try {
    await animeIndex().deleteDocument(String(id));
  } catch {
    // Index may be unavailable; the DB remains the source of truth.
  }
}

export function meiliHealthy(): Promise<boolean> {
  return meiliClient()
    .health()
    .then((health) => health.status === "available")
    .catch(() => false);
}
