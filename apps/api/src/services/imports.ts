import type { WatchStatus } from "@prisma/client";
import type { ImportJobDTO } from "@ssa/shared";
import { prisma } from "../db";
import { notifyUser } from "./notifications";

export interface MalEntry {
  malId: number | null;
  title: string;
  watched: number;
  status: WatchStatus;
}

const MAL_STATUS: Record<string, WatchStatus> = {
  "1": "WATCHING",
  "2": "COMPLETED",
  "3": "ON_HOLD",
  "4": "DROPPED",
  "6": "PLANNED"
};

function decodeEntities(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

function tag(block: string, name: string): string | null {
  const match = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i").exec(block);
  return match ? decodeEntities(match[1]!) : null;
}

/** Parse a MAL XML export into watchlist entries. Pure; unit-tested. */
export function parseMalExport(xml: string): MalEntry[] {
  const entries: MalEntry[] = [];
  const blocks = xml.match(/<anime>[\s\S]*?<\/anime>/gi) ?? [];
  for (const block of blocks.slice(0, 500)) {
    const title = tag(block, "series_title");
    if (!title) continue;
    const idText = tag(block, "series_animedb_id");
    const watchedText = tag(block, "my_watched_episodes");
    const statusText = tag(block, "my_status");
    const watched = watchedText ? Number.parseInt(watchedText, 10) : 0;
    entries.push({
      malId: idText && /^\d+$/.test(idText) ? Number(idText) : null,
      title,
      watched: Number.isFinite(watched) && watched > 0 ? watched : 0,
      status: MAL_STATUS[statusText ?? ""] ?? "PLANNED"
    });
  }
  return entries;
}

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function findCatalogAnime(title: string) {
  const exact = await prisma.anime.findFirst({
    where: { title: { equals: title, mode: "insensitive" } },
    orderBy: { popularity: "desc" },
    select: { id: true, title: true }
  });
  if (exact) return exact;
  const normalized = normalizeTitle(title);
  if (!normalized) return null;
  const candidates = await prisma.anime.findMany({
    orderBy: { popularity: "desc" },
    select: { id: true, title: true, altTitlesJson: true },
    take: 500
  });
  for (const candidate of candidates) {
    const titles = [candidate.title, ...(Array.isArray(candidate.altTitlesJson) ? candidate.altTitlesJson : [])]
      .filter((value): value is string => typeof value === "string")
      .map(normalizeTitle);
    if (titles.includes(normalized)) return { id: candidate.id, title: candidate.title };
  }
  const partial = candidates.find((candidate) => normalizeTitle(candidate.title).includes(normalized));
  return partial ? { id: partial.id, title: partial.title } : null;
}

interface ImportOutcome {
  matched: number;
  unmatched: string[];
  entries: number;
}

async function applyEntries(userId: string, profileId: string, entries: { title: string; status: WatchStatus; watched?: number }[]): Promise<ImportOutcome> {
  let matched = 0;
  const unmatched: string[] = [];
  for (const entry of entries.slice(0, 500)) {
    const anime = await findCatalogAnime(entry.title);
    if (!anime) {
      unmatched.push(entry.title);
      continue;
    }
    await prisma.watchlistItem.upsert({
      where: { profileId_animeId: { profileId, animeId: anime.id } },
      update: { status: entry.status },
      create: { profileId, animeId: anime.id, status: entry.status }
    });
    matched += 1;
    if (entry.watched && entry.watched > 0) {
      const episode = await prisma.episode.findFirst({
        where: { animeId: anime.id, number: entry.watched },
        include: { season: { select: { number: true } } }
      });
      if (episode) {
        const completed = entry.status === "COMPLETED" || entry.watched > episode.number;
        await prisma.watchProgress.upsert({
          where: { profileId_episodeId: { profileId, episodeId: episode.id } },
          update: { completed, positionSec: completed ? episode.durationSec : 0 },
          create: {
            profileId,
            episodeId: episode.id,
            animeId: anime.id,
            positionSec: completed ? episode.durationSec : 0,
            durationSec: episode.durationSec,
            completed
          }
        });
      }
    }
  }
  void userId;
  return { matched, unmatched: unmatched.slice(0, 50), entries: entries.length };
}

async function finishJob(jobId: string, outcome: ImportOutcome | null, error: string | null) {
  return prisma.importJob.update({
    where: { id: jobId },
    data: {
      status: error ? "FAILED" : "DONE",
      error,
      finishedAt: new Date(),
      result: outcome
        ? { matched: outcome.matched, unmatched: outcome.unmatched, entries: outcome.entries }
        : { matched: 0, unmatched: [], entries: 0 }
    }
  });
}

export async function runMalImport(userId: string, profileId: string, xml: string): Promise<ImportJobDTO> {
  const job = await prisma.importJob.create({
    data: { userId, source: "MAL", status: "RUNNING", payload: { bytes: xml.length } }
  });
  try {
    const entries = parseMalExport(xml);
    if (entries.length === 0) throw new Error("No <anime> entries found in the MAL export");
    const outcome = await applyEntries(userId, profileId, entries);
    const finished = await finishJob(job.id, outcome, null);
    await notifyUser({
      userId,
      type: "import",
      title: "MyAnimeList import finished",
      body: `Matched ${outcome.matched} of ${outcome.entries} titles.`,
      href: "/account"
    }).catch(() => undefined);
    return serializeJob(finished);
  } catch (error) {
    const finished = await finishJob(job.id, null, (error as Error).message.slice(0, 500));
    return serializeJob(finished);
  }
}

const ANILIST_STATUS: Record<string, WatchStatus> = {
  CURRENT: "WATCHING",
  REPEATING: "WATCHING",
  PLANNING: "PLANNED",
  COMPLETED: "COMPLETED",
  PAUSED: "ON_HOLD",
  DROPPED: "DROPPED"
};

interface AniListListResponse {
  data?: {
    MediaListCollection?: {
      lists?: {
        entries?: {
          status?: string;
          progress?: number;
          media?: { id?: number; title?: { romaji?: string; english?: string; native?: string } };
        }[];
      }[];
    };
  };
  errors?: { message?: string }[];
}

export async function runAnilistImport(
  userId: string,
  profileId: string,
  input: { username?: string; token?: string }
): Promise<ImportJobDTO> {
  const job = await prisma.importJob.create({
    data: { userId, source: "ANILIST", status: "RUNNING", payload: { username: input.username ?? null, token: Boolean(input.token) } }
  });
  try {
    const query = `query ($userName: String) {
      MediaListCollection(userName: $userName, type: ANIME) {
        lists { entries { status progress media { id title { romaji english native } } } }
      }
    }`;
    const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
    if (input.token) headers.Authorization = `Bearer ${input.token}`;
    const response = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers,
      body: JSON.stringify({ query, variables: { userName: input.username ?? null } }),
      signal: AbortSignal.timeout(20_000)
    });
    if (!response.ok) throw new Error(`AniList responded ${response.status}`);
    const payload = (await response.json()) as AniListListResponse;
    if (payload.errors?.length) throw new Error(payload.errors[0]?.message ?? "AniList rejected the request");
    const entries = (payload.data?.MediaListCollection?.lists ?? [])
      .flatMap((list) => list.entries ?? [])
      .map((entry) => {
        const title = entry.media?.title?.english ?? entry.media?.title?.romaji ?? entry.media?.title?.native ?? "";
        return { title, status: ANILIST_STATUS[entry.status ?? ""] ?? "PLANNED", watched: entry.progress ?? 0 };
      })
      .filter((entry) => entry.title.length > 0);
    if (entries.length === 0) throw new Error("AniList returned no list entries (is the profile public?)");
    const outcome = await applyEntries(userId, profileId, entries);
    const finished = await finishJob(job.id, outcome, null);
    await notifyUser({
      userId,
      type: "import",
      title: "AniList import finished",
      body: `Matched ${outcome.matched} of ${outcome.entries} titles.`,
      href: "/account"
    }).catch(() => undefined);
    return serializeJob(finished);
  } catch (error) {
    const finished = await finishJob(job.id, null, (error as Error).message.slice(0, 500));
    return serializeJob(finished);
  }
}

export function serializeJob(job: {
  id: string;
  source: string;
  status: string;
  result: unknown;
  error: string | null;
  createdAt: Date;
  finishedAt: Date | null;
}): ImportJobDTO {
  return {
    id: job.id,
    source: job.source as ImportJobDTO["source"],
    status: job.status as ImportJobDTO["status"],
    result: (job.result ?? {}) as Record<string, unknown>,
    error: job.error,
    createdAt: job.createdAt.toISOString(),
    finishedAt: job.finishedAt ? job.finishedAt.toISOString() : null
  };
}
