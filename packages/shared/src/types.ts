export type WatchStatus = "WATCHING" | "PLANNED" | "COMPLETED" | "ON_HOLD" | "DROPPED";
export type AudioMode = "SUB" | "DUB";
export type SeasonName = "WINTER" | "SPRING" | "SUMMER" | "FALL";
export type AiringStatus = "AIRING" | "FINISHED" | "UPCOMING";
export type ChapterKind = "intro" | "recap" | "credits" | "chapter";
export type SortKey = "popular" | "newest" | "rating" | "az";
export type Role = "USER" | "ADMIN";

export interface PlaybackSettings {
  autoplay: boolean;
  skipIntro: boolean;
  subtitleLang: string | null;
  subtitleSize: "S" | "M" | "L";
  subtitleColor: string;
  subtitleBackground: number;
  subtitleEdge: "none" | "outline" | "shadow";
  qualityCap: "auto" | "1080p" | "720p" | "480p" | "360p";
  volume: number;
  muted: boolean;
}

export interface NotificationSettings {
  newEpisodes: boolean;
  reminders: boolean;
  watchParty: boolean;
}

export interface UserSettings {
  playback?: Partial<PlaybackSettings>;
  notifications?: Partial<NotificationSettings>;
}

export interface ProfileDTO {
  id: string;
  name: string;
  avatar: string;
  isKids: boolean;
  maxAgeRating: number | null;
  hasPin: boolean;
}

export interface UserDTO {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  theme: string;
  settings: UserSettings;
  profiles: ProfileDTO[];
  termsAcceptedAt: string | null;
  createdAt: string;
}

export interface GenreDTO {
  id: number;
  name: string;
  slug: string;
}

export interface AnimeCardDTO {
  id: number;
  slug: string;
  title: string;
  poster: string;
  banner: string;
  year: number;
  season: SeasonName;
  status: AiringStatus;
  ratingAvg: number;
  ageRating: string;
  episodeCount: number;
  audioModes: AudioMode[];
  genres: string[];
  popularity: number;
}

export interface HomeHeroDTO extends AnimeCardDTO {
  synopsis: string;
  altTitles: string[];
}

export interface HomeRowsDTO {
  hero: HomeHeroDTO[];
  popular: AnimeCardDTO[];
  newOnSsa: AnimeCardDTO[];
  simulcast: AnimeCardDTO[];
  topRated: AnimeCardDTO[];
  genres: GenreDTO[];
}

export interface ChapterDTO {
  kind: ChapterKind;
  title: string;
  startSec: number;
  endSec?: number | null;
}

export interface EpisodeProgressDTO {
  positionSec: number;
  durationSec: number;
  completed: boolean;
  updatedAt: string;
}

export interface EpisodeVariantDTO {
  id: number;
  quality: string;
  bandwidth: number;
  status: "PROCESSING" | "READY" | "FAILED";
  providerId: string;
  hlsPath: string;
}

export interface EpisodeDTO {
  id: number;
  animeId: number;
  seasonId: number;
  seasonNumber: number;
  number: number;
  title: string;
  synopsis: string;
  durationSec: number;
  thumb: string | null;
  airDate: string | null;
  arc: string | null;
  isFiller: boolean;
  audioMode: AudioMode;
  chapters: ChapterDTO[];
  progress?: EpisodeProgressDTO | null;
  /** Only populated on admin detail responses. */
  variants?: EpisodeVariantDTO[];
}

export interface SeasonDTO {
  id: number;
  number: number;
  title: string;
  synopsis: string | null;
  episodes: EpisodeDTO[];
}

export interface AnimeDetailDTO extends AnimeCardDTO {
  synopsis: string;
  altTitles: string[];
  studio: { id: number; name: string } | null;
  seasons: SeasonDTO[];
  related: AnimeCardDTO[];
  userRating: number | null;
}

export interface Paginated<T> {
  items: T[];
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
}

export interface StreamVariantDTO {
  quality: string;
  bandwidth: number;
  url: string;
}

export interface SubtitleDTO {
  label: string;
  lang: string;
  src: string;
  default: boolean;
  kind: string;
}

export interface MarkerDTO {
  start: number;
  end: number;
}

export interface StreamResponseDTO {
  episodeId: number;
  provider: string;
  external: boolean;
  embedUrl: string | null;
  /** The audio track that is actually being served. */
  audioMode: AudioMode;
  /** The audio track the caller asked for (may differ when a dub is missing). */
  requestedAudio?: AudioMode;
  /** True when the requested dub was unavailable and the original track is served instead. */
  audioFallback?: boolean;
  /** Audio tracks that have a playable source for this episode. */
  availableAudio?: AudioMode[];
  variants: StreamVariantDTO[];
  subtitles: SubtitleDTO[];
  chapters: ChapterDTO[];
  intro: MarkerDTO | null;
  outro: MarkerDTO | null;
  expiresAt: string;
}

export interface ContinueWatchingDTO {
  animeId: number;
  slug: string;
  title: string;
  poster: string;
  banner: string;
  episodeId: number;
  episodeNumber: number;
  seasonNumber: number;
  episodeTitle: string;
  positionSec: number;
  durationSec: number;
  completed: boolean;
  updatedAt: string;
  nextEpisodeId: number | null;
  nextEpisodeNumber: number | null;
  nextSeasonNumber: number | null;
  totalEpisodes: number;
}

export interface WatchlistItemDTO {
  id: string;
  status: WatchStatus;
  createdAt: string;
  updatedAt: string;
  anime: AnimeCardDTO;
}

export interface CommentDTO {
  id: string;
  animeId: number;
  profileId: string;
  profileName: string;
  avatar: string;
  body: string;
  createdAt: string;
}

export interface ScheduleEntryDTO {
  id: number;
  animeId: number;
  slug: string;
  title: string;
  poster: string;
  genres: string[];
  episodeNumber: number;
  episodeTitle: string;
  airAt: string;
}

export interface NotificationDTO {
  id: string;
  type: string;
  title: string;
  body: string;
  href: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface DeviceSessionDTO {
  id: string;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  current: boolean;
}

export interface ImportJobDTO {
  id: string;
  source: "ANILIST" | "MAL";
  status: "QUEUED" | "RUNNING" | "DONE" | "FAILED";
  result: Record<string, unknown>;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface PartyMemberDTO {
  id: string;
  profileId: string;
  displayName: string;
  role: "host" | "guest";
  joinedAt: string;
}

export interface PartyMessageDTO {
  id: string;
  profileId: string | null;
  displayName: string;
  body: string;
  kind: "chat" | "reaction" | "system";
  createdAt: string;
}

export interface PartyStateDTO {
  id: string;
  code: string;
  animeId: number;
  episodeId: number | null;
  slug: string;
  episodeNumber: number | null;
  isPlaying: boolean;
  positionSec: number;
  updatedAt: string;
  hostProfileId: string | null;
  members: PartyMemberDTO[];
  messages: PartyMessageDTO[];
}

export type PartyServerEvent =
  | { type: "state"; state: PartyStateDTO }
  | { type: "sync"; positionSec: number; isPlaying: boolean; at: number; by: string | null }
  | { type: "chat"; message: PartyMessageDTO }
  | { type: "reaction"; emoji: string; displayName: string; at: number }
  | { type: "system"; body: string; at: number }
  | { type: "error"; message: string };

export type PartyClientEvent =
  | { type: "sync"; positionSec: number; isPlaying: boolean }
  | { type: "chat"; body: string }
  | { type: "reaction"; emoji: string }
  | { type: "resync" };

export interface ProviderInfoDTO {
  id: string;
  label: string;
  kind: "DEMO" | "OWNED_MEDIA" | "EXTERNAL";
  enabled: boolean;
  external: boolean;
  healthy: boolean;
  lastCheckedAt: string | null;
  config: Record<string, unknown>;
  episodeCount: number;
}

export interface AdminStatsDTO {
  anime: number;
  episodes: number;
  users: number;
  profiles: number;
  variants: number;
  processing: number;
  failed: number;
  watchMinutes: number;
}

export interface AuditLogDTO {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  meta: Record<string, unknown>;
  createdAt: string;
  actor: string | null;
}

export interface FeatureFlagDTO {
  key: string;
  enabled: boolean;
  description: string;
}

export interface AdminUserDTO {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  createdAt: string;
  profiles: { id: string; name: string; isKids: boolean }[];
  watchItems: number;
}
