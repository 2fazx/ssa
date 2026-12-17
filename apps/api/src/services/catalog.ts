import type { AnimeQuery } from "@ssa/shared";
import { ageRatingRank, buildSearchFilters, mapMeiliHit, MEILI_SORT } from "@ssa/shared";
import { prisma } from "../db";
import { animeIndex, ensureIndex } from "../meili";
import { animeCard, ANIME_INCLUDE } from "../lib/format";
import { pageMeta } from "../lib/http";

const KNOWN_AGE_LABELS = ["G", "PG", "PG-13", "R", "18+"];

export function allowedAgeLabels(maxRank: number | null | undefined): string[] | null {
  if (maxRank === null || maxRank === undefined) return null;
  return KNOWN_AGE_LABELS.filter((label) => ageRatingRank(label) <= maxRank);
}

export async function kidsMaxAge(profileId: string | undefined, userId?: string): Promise<number | null> {
  if (!profileId) return null;
  const profile = await prisma.profile.findUnique({ where: { id: profileId }, select: { isKids: true, maxAgeRating: true, userId: true } });
  if (!profile) return null;
  // The kids filter only applies when a signed-in owner passes their own
  // profile; anonymous callers cannot select a profile to probe its settings.
  if (!userId || profile.userId !== userId) return null;
  return profile.isKids ? (profile.maxAgeRating ?? 7) : null;
}

export function buildAnimeWhere(input: AnimeQuery, kids: number | null) {
  const where: Record<string, unknown> = {};
  const and: Record<string, unknown>[] = [];

  if (input.q) {
    and.push({
      OR: [
        { title: { contains: input.q, mode: "insensitive" } },
        { studio: { name: { contains: input.q, mode: "insensitive" } } },
        { genres: { some: { genre: { name: { contains: input.q, mode: "insensitive" } } } } }
      ]
    });
  }
  if (input.genres.length > 0) {
    and.push({ genres: { some: { genre: { slug: { in: input.genres } } } } });
  }
  if (input.season) where.season = input.season;
  if (input.year) where.year = input.year;
  if (input.status) where.status = input.status;
  if (input.audio) where.audioModes = { has: input.audio };
  if (input.studio) and.push({ studio: { slug: input.studio } });
  const labels = allowedAgeLabels(kids);
  if (labels) where.ageRating = { in: labels };
  if (and.length > 0) where.AND = and;
  return where;
}

function orderByFor(sort: AnimeQuery["sort"]) {
  switch (sort) {
    case "newest":
      return [{ year: "desc" as const }, { createdAt: "desc" as const }];
    case "rating":
      return [{ ratingAvg: "desc" as const }, { popularity: "desc" as const }];
    case "az":
      return [{ title: "asc" as const }];
    case "popular":
    default:
      return [{ popularity: "desc" as const }, { ratingAvg: "desc" as const }];
  }
}

export async function browseAnime(input: AnimeQuery, kids: number | null = null) {
  const where = buildAnimeWhere(input, kids);
  const skip = (input.page - 1) * input.perPage;
  const [total, rows] = await Promise.all([
    prisma.anime.count({ where }),
    prisma.anime.findMany({
      where,
      include: ANIME_INCLUDE,
      orderBy: orderByFor(input.sort),
      skip,
      take: input.perPage
    })
  ]);
  return { items: rows.map(animeCard), ...pageMeta(total, input.page, input.perPage) };
}

export async function searchAnime(input: AnimeQuery, kids: number | null = null) {
  const query = input.q?.trim() ?? "";
  if (!query) {
    return { items: [], ...pageMeta(0, input.page, input.perPage) };
  }
  const meiliReady = await ensureIndex();
  if (meiliReady) {
    try {
      const filters = buildSearchFilters({
        genres: input.genres,
        season: input.season,
        year: input.year,
        status: input.status,
        audio: input.audio,
        maxAgeRating: kids ?? undefined
      });
      const result = await animeIndex().search(query, {
        filter: filters.length > 0 ? filters.join(" AND ") : undefined,
        sort: MEILI_SORT[input.sort],
        page: input.page,
        hitsPerPage: input.perPage,
        attributesToHighlight: []
      });
      const totalHits = result.totalHits;
      if (result.hits.length > 0 || totalHits > 0) {
        return {
          items: result.hits.map((hit) => mapMeiliHit(hit)),
          ...pageMeta(totalHits, input.page, input.perPage)
        };
      }
    } catch {
      // Fall through to Postgres.
    }
  }
  return browseAnime({ ...input, q: query }, kids);
}

export async function animeBySlug(slug: string, profileId?: string) {
  const anime = await prisma.anime.findUnique({
    where: { slug },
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
              progress: profileId
                ? { where: { profileId }, take: 1 }
                : false
            }
          }
        }
      }
    }
  });
  if (!anime) return null;

  const genreIds = anime.genres.map((entry) => entry.genreId);
  const relatedRows = genreIds.length
    ? await prisma.anime.findMany({
        where: { id: { not: anime.id }, genres: { some: { genreId: { in: genreIds } } } },
        include: ANIME_INCLUDE,
        orderBy: [{ popularity: "desc" }],
        take: 12
      })
    : [];

  let userRating: number | null = null;
  if (profileId) {
    const rating = await prisma.rating.findUnique({
      where: { profileId_animeId: { profileId, animeId: anime.id } },
      select: { score: true }
    });
    userRating = rating?.score ?? null;
  }

  return {
    anime,
    related: relatedRows,
    userRating,
    genreIds
  };
}
