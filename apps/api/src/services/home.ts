import type { HomeRowsDTO } from "@ssa/shared";
import { prisma } from "../db";
import { cacheGet, cacheSet } from "../redis";
import { animeCard, ANIME_INCLUDE } from "../lib/format";

const CACHE_KEY = "ssa:home:rows:v1";
const CACHE_TTL = 30;

async function buildHomeRows(): Promise<HomeRowsDTO> {
  const [heroRows, popular, newOnSsa, simulcast, topRated, genres] = await Promise.all([
    prisma.anime.findMany({
      include: ANIME_INCLUDE,
      orderBy: [{ popularity: "desc" }, { ratingAvg: "desc" }],
      take: 5
    }),
    prisma.anime.findMany({ include: ANIME_INCLUDE, orderBy: [{ popularity: "desc" }], take: 12 }),
    prisma.anime.findMany({ include: ANIME_INCLUDE, orderBy: [{ year: "desc" }, { createdAt: "desc" }], take: 12 }),
    prisma.anime.findMany({
      include: ANIME_INCLUDE,
      where: { status: "AIRING" },
      orderBy: [{ popularity: "desc" }],
      take: 12
    }),
    prisma.anime.findMany({ include: ANIME_INCLUDE, orderBy: [{ ratingAvg: "desc" }, { popularity: "desc" }], take: 12 }),
    prisma.genre.findMany({ orderBy: { name: "asc" } })
  ]);

  return {
    hero: heroRows.map((anime) => ({
      ...animeCard(anime),
      synopsis: anime.synopsis,
      altTitles: Array.isArray(anime.altTitlesJson)
        ? (anime.altTitlesJson as unknown[]).filter((entry): entry is string => typeof entry === "string")
        : []
    })),
    popular: popular.map(animeCard),
    newOnSsa: newOnSsa.map(animeCard),
    simulcast: simulcast.map(animeCard),
    topRated: topRated.map(animeCard),
    genres: genres.map((genre) => ({ id: genre.id, name: genre.name, slug: genre.slug }))
  };
}

export async function homeRows(): Promise<HomeRowsDTO> {
  const cached = await cacheGet<HomeRowsDTO>(CACHE_KEY);
  if (cached) return cached;
  const rows = await buildHomeRows();
  await cacheSet(CACHE_KEY, rows, CACHE_TTL);
  return rows;
}

export async function invalidateHomeCache(): Promise<void> {
  const { cacheDel } = await import("../redis");
  await cacheDel(CACHE_KEY);
}
