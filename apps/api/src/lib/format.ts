import type { Anime, Genre, Studio, Season, User, Profile, WatchProgress, Chapter } from "@prisma/client";
import type {
  AnimeCardDTO,
  AnimeDetailDTO,
  ChapterDTO,
  EpisodeDTO,
  ProfileDTO,
  SeasonDTO,
  UserDTO,
  UserSettings,
  WatchStatus,
  WatchlistItemDTO
} from "@ssa/shared";

export type AnimeWithRelations = Anime & {
  studio: Studio | null;
  genres: { genre: Genre }[];
};

export type EpisodeWithRelations = {
  id: number;
  animeId: number;
  seasonId: number;
  number: number;
  title: string;
  synopsis: string;
  durationSec: number;
  thumb: string | null;
  airDate: Date | null;
  arc: string | null;
  isFiller: boolean;
  audioMode: "SUB" | "DUB";
  chaptersJson: unknown;
  season?: Pick<Season, "number"> | null;
  chapters?: Pick<Chapter, "kind" | "title" | "startSec" | "endSec">[];
  progress?: Pick<WatchProgress, "positionSec" | "durationSec" | "completed" | "updatedAt"> | Pick<WatchProgress, "positionSec" | "durationSec" | "completed" | "updatedAt">[] | null;
};

export function parseAltTitles(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
}

const CHAPTER_KINDS = new Set(["intro", "recap", "credits", "chapter"]);

export function parseChapters(value: unknown): ChapterDTO[] {
  if (!Array.isArray(value)) return [];
  const out: ChapterDTO[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.startSec !== "number" || !Number.isFinite(row.startSec) || row.startSec < 0) continue;
    if (typeof row.title !== "string" || row.title.trim().length === 0) continue;
    const kind = typeof row.kind === "string" && CHAPTER_KINDS.has(row.kind) ? (row.kind as ChapterDTO["kind"]) : "chapter";
    const endSec = typeof row.endSec === "number" && Number.isFinite(row.endSec) ? row.endSec : null;
    out.push({ kind, title: row.title.slice(0, 80), startSec: Math.floor(row.startSec), endSec });
  }
  return out.sort((a, b) => a.startSec - b.startSec);
}

export function chaptersFromRows(rows: Pick<Chapter, "kind" | "title" | "startSec" | "endSec">[] | undefined): ChapterDTO[] {
  if (!rows || rows.length === 0) return [];
  return rows
    .filter((row) => CHAPTER_KINDS.has(row.kind))
    .map((row) => ({
      kind: row.kind as ChapterDTO["kind"],
      title: row.title,
      startSec: row.startSec,
      endSec: row.endSec
    }))
    .sort((a, b) => a.startSec - b.startSec);
}

export function animeCard(anime: AnimeWithRelations): AnimeCardDTO {
  return {
    id: anime.id,
    slug: anime.slug,
    title: anime.title,
    poster: anime.poster,
    banner: anime.banner,
    year: anime.year,
    season: anime.season,
    status: anime.status,
    ratingAvg: anime.ratingAvg,
    ageRating: anime.ageRating,
    episodeCount: anime.episodeCount,
    audioModes: anime.audioModes,
    genres: anime.genres.map((entry) => entry.genre.name),
    popularity: anime.popularity
  };
}

export function episodeDto(episode: EpisodeWithRelations): EpisodeDTO {
  const chapters = chaptersFromRows(episode.chapters);
  const progressRow = Array.isArray(episode.progress) ? episode.progress[0] ?? null : episode.progress ?? null;
  return {
    id: episode.id,
    animeId: episode.animeId,
    seasonId: episode.seasonId,
    seasonNumber: episode.season?.number ?? 1,
    number: episode.number,
    title: episode.title,
    synopsis: episode.synopsis,
    durationSec: episode.durationSec,
    thumb: episode.thumb,
    airDate: episode.airDate ? episode.airDate.toISOString() : null,
    arc: episode.arc,
    isFiller: episode.isFiller,
    audioMode: episode.audioMode,
    chapters: chapters.length > 0 ? chapters : parseChapters(episode.chaptersJson),
    progress: progressRow
      ? {
          positionSec: progressRow.positionSec,
          durationSec: progressRow.durationSec,
          completed: progressRow.completed,
          updatedAt: progressRow.updatedAt.toISOString()
        }
      : null
  };
}

export function seasonDto(season: Season & { episodes: EpisodeWithRelations[] }): SeasonDTO {
  return {
    id: season.id,
    number: season.number,
    title: season.title,
    synopsis: season.synopsis,
    episodes: season.episodes.map(episodeDto)
  };
}

export function animeDetail(
  anime: AnimeWithRelations & {
    synopsis: string;
    altTitlesJson: unknown;
    seasons: (Season & { episodes: EpisodeWithRelations[] })[];
    related: AnimeWithRelations[];
  },
  userRating: number | null
): AnimeDetailDTO {
  return {
    ...animeCard(anime),
    synopsis: anime.synopsis,
    altTitles: parseAltTitles(anime.altTitlesJson),
    studio: anime.studio ? { id: anime.studio.id, name: anime.studio.name } : null,
    seasons: anime.seasons.map(seasonDto),
    related: anime.related.map(animeCard),
    userRating
  };
}

export function profileDto(profile: Profile): ProfileDTO {
  return {
    id: profile.id,
    name: profile.name,
    avatar: profile.avatar,
    isKids: profile.isKids,
    maxAgeRating: profile.maxAgeRating,
    hasPin: Boolean(profile.kidsPinHash)
  };
}

function parseSettings(value: unknown): UserSettings {
  if (!value || typeof value !== "object") return {};
  const record = value as Record<string, unknown>;
  const settings: UserSettings = {};
  if (record.playback && typeof record.playback === "object") settings.playback = record.playback as UserSettings["playback"];
  if (record.notifications && typeof record.notifications === "object") {
    settings.notifications = record.notifications as UserSettings["notifications"];
  }
  return settings;
}

export function userDto(user: User & { profiles: Profile[] }): UserDTO {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    theme: user.theme,
    settings: parseSettings(user.settings),
    profiles: user.profiles.map(profileDto),
    termsAcceptedAt: user.termsAcceptedAt ? user.termsAcceptedAt.toISOString() : null,
    createdAt: user.createdAt.toISOString()
  };
}

export function watchlistDto(
  item: { id: string; status: WatchStatus; createdAt: Date; updatedAt: Date; anime: AnimeWithRelations }
): WatchlistItemDTO {
  return {
    id: item.id,
    status: item.status,
    createdAt: item.createdAt.toISOString(),
    updatedAt: item.updatedAt.toISOString(),
    anime: animeCard(item.anime)
  };
}

export const ANIME_INCLUDE = {
  studio: true,
  genres: { include: { genre: true } }
} as const;

export const EPISODE_INCLUDE = {
  season: { select: { number: true } },
  chapters: { orderBy: { startSec: "asc" } }
} as const;
