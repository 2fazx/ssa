import type { Job } from "bullmq";
import { prisma } from "./db";

interface AniListMedia {
  id: number;
  title?: { romaji?: string; english?: string; native?: string };
  nextAiringEpisode?: { episode: number; airingAt: number } | null;
}

interface AniListResponse {
  data?: { Page?: { media?: AniListMedia[] } };
  errors?: { message?: string }[];
}

const QUERY = `query ($page: Int) {
  Page(page: $page, perPage: 50) {
    media(type: ANIME, status: RELEASING, sort: POPULARITY_DESC) {
      id
      title { romaji english native }
      nextAiringEpisode { episode airingAt }
    }
  }
}`;

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

async function fetchAiring(page: number): Promise<AniListMedia[]> {
  const response = await fetch("https://graphql.anilist.co", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query: QUERY, variables: { page } }),
    signal: AbortSignal.timeout(20_000)
  });
  if (!response.ok) throw new Error(`AniList responded ${response.status}`);
  const payload = (await response.json()) as AniListResponse;
  if (payload.errors?.length) throw new Error(payload.errors[0]?.message ?? "AniList error");
  return payload.data?.Page?.media ?? [];
}

export async function processIngest(_job: Job): Promise<{ updated: number; matched: number }> {
  const catalog = await prisma.anime.findMany({ select: { id: true, title: true, altTitlesJson: true } });
  const byTitle = new Map<string, number>();
  for (const anime of catalog) {
    byTitle.set(normalizeTitle(anime.title), anime.id);
    if (Array.isArray(anime.altTitlesJson)) {
      for (const alt of anime.altTitlesJson) {
        if (typeof alt === "string") byTitle.set(normalizeTitle(alt), anime.id);
      }
    }
  }

  let matched = 0;
  let updated = 0;
  for (const page of [1, 2, 3]) {
    const media = await fetchAiring(page);
    for (const entry of media) {
      if (!entry.nextAiringEpisode) continue;
      const names = [entry.title?.english, entry.title?.romaji, entry.title?.native].filter(
        (value): value is string => typeof value === "string" && value.length > 0
      );
      let animeId: number | undefined;
      for (const name of names) {
        animeId = byTitle.get(normalizeTitle(name));
        if (animeId) break;
      }
      if (!animeId) continue;
      matched += 1;
      const airAt = new Date(entry.nextAiringEpisode.airingAt * 1000);
      const episodeNumber = entry.nextAiringEpisode.episode;
      const existing = await prisma.scheduleEntry.findUnique({
        where: { animeId_episodeNumber: { animeId, episodeNumber } }
      });
      if (existing) {
        if (existing.airAt.getTime() !== airAt.getTime()) {
          await prisma.scheduleEntry.update({ where: { id: existing.id }, data: { airAt } });
          updated += 1;
        }
        continue;
      }
      await prisma.scheduleEntry.create({
        data: { animeId, episodeNumber, title: `Episode ${episodeNumber}`, airAt }
      });
      await prisma.anime.update({ where: { id: animeId }, data: { status: "AIRING" } }).catch(() => undefined);
      updated += 1;
    }
  }
  return { matched, updated };
}
