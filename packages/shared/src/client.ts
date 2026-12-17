import type {
  AdminStatsDTO,
  AdminUserDTO,
  AnimeCardDTO,
  AnimeDetailDTO,
  AuditLogDTO,
  CommentDTO,
  ContinueWatchingDTO,
  DeviceSessionDTO,
  EpisodeDTO,
  FeatureFlagDTO,
  GenreDTO,
  HomeRowsDTO,
  ImportJobDTO,
  NotificationDTO,
  Paginated,
  PartyStateDTO,
  ProviderInfoDTO,
  ScheduleEntryDTO,
  StreamResponseDTO,
  UserDTO,
  UserSettings,
  WatchStatus,
  WatchlistItemDTO
} from "./types";

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;

  constructor(status: number, message: string, code?: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface SsaClientOptions {
  baseUrl?: string;
  fetcher?: typeof fetch;
  getToken?: () => string | null | undefined;
  getProfileId?: () => string | null | undefined;
}

type QueryValue = string | number | boolean | string[] | number[] | null | undefined;

export function buildQuery(params: Record<string, QueryValue>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      search.set(key, value.join(","));
    } else {
      search.set(key, String(value));
    }
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

function defaultBaseUrl(): string {
  if (typeof window !== "undefined") return "/api";
  // Read API_URL without requiring @types/node so the shared package typechecks
  // identically in browser-only and server builds.
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  return env?.API_URL ? `${env.API_URL.replace(/\/$/, "")}/api` : "http://localhost:4000/api";
}

export class SsaClient {
  private readonly baseUrl: string;
  private readonly fetcher: typeof fetch;
  private readonly getToken?: () => string | null | undefined;
  private readonly getProfileId?: () => string | null | undefined;

  constructor(options: SsaClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? defaultBaseUrl()).replace(/\/$/, "");
    this.fetcher = options.fetcher ?? ((input, init) => fetch(input, init));
    this.getToken = options.getToken;
    this.getProfileId = options.getProfileId;
  }

  private async request<T>(method: string, path: string, body?: unknown, init?: RequestInit): Promise<T> {
    const headers = new Headers(init?.headers);
    if (body !== undefined) headers.set("Content-Type", "application/json");
    const token = this.getToken?.();
    if (token) headers.set("Authorization", `Bearer ${token}`);
    const response = await this.fetcher(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: "include",
      cache: "no-store",
      ...init
    });
    if (response.status === 204) return undefined as T;
    const text = await response.text();
    let payload: any = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = { error: text };
      }
    }
    if (!response.ok) {
      const error = payload?.error;
      const message = typeof error === "string" ? error : error?.message ?? `Request failed (${response.status})`;
      const code = typeof error === "object" && error ? error.code : payload?.code;
      throw new ApiError(response.status, message, code, payload?.error?.details ?? payload?.details);
    }
    return payload as T;
  }

  private get<T>(path: string, params: Record<string, QueryValue> = {}): Promise<T> {
    return this.request<T>("GET", `${path}${buildQuery(params)}`);
  }

  // ── Auth ────────────────────────────────────────────────────────────────
  signup(input: { email: string; password: string; displayName: string; acceptTerms: true }) {
    return this.request<{ user: UserDTO }>("POST", "/auth/signup", input);
  }
  login(input: { email: string; password: string }) {
    return this.request<{ user: UserDTO }>("POST", "/auth/login", input);
  }
  refresh() {
    return this.request<{ user: UserDTO }>("POST", "/auth/refresh", {});
  }
  logout() {
    return this.request<{ ok: true }>("POST", "/auth/logout", {});
  }
  /** Server derives the OAuth redirect URI from OAUTH_REDIRECT_BASE. */
  oauth(input: { provider: "google" | "discord"; code: string; acceptTerms: true }) {
    return this.request<{ user: UserDTO }>("POST", "/auth/oauth", input);
  }
  oauthProviders() {
    return this.get<{ google: boolean; discord: boolean }>("/auth/oauth/providers");
  }
  requestPasswordReset(email: string) {
    return this.request<{ ok: true }>("POST", "/auth/password/forgot", { email });
  }
  resetPassword(input: { token: string; password: string }) {
    return this.request<{ ok: true }>("POST", "/auth/password/reset", input);
  }
  me() {
    return this.get<{ user: UserDTO }>("/auth/me");
  }
  updateMe(input: { displayName?: string; theme?: string; settings?: UserSettings }) {
    return this.request<{ user: UserDTO }>("PATCH", "/auth/me", input);
  }
  deleteMe(password: string) {
    return this.request<{ ok: true }>("DELETE", "/auth/me", { password });
  }

  // ── Profiles ────────────────────────────────────────────────────────────
  createProfile(input: { name: string; avatar: string; isKids?: boolean; kidsPin?: string; maxAgeRating?: number | null }) {
    return this.request<{ profile: UserDTO["profiles"][number] }>("POST", "/profiles", input);
  }
  updateProfile(id: string, input: Record<string, unknown>) {
    return this.request<{ profile: UserDTO["profiles"][number] }>("PATCH", `/profiles/${id}`, input);
  }
  deleteProfile(id: string) {
    return this.request<{ ok: true }>("DELETE", `/profiles/${id}`);
  }
  verifyPin(id: string, pin: string) {
    return this.request<{ valid: boolean }>("POST", `/profiles/${id}/verify-pin`, { pin });
  }

  // ── Catalog ─────────────────────────────────────────────────────────────
  homeRows() {
    return this.get<HomeRowsDTO>("/home/rows");
  }
  genres() {
    return this.get<{ items: GenreDTO[] }>("/genres");
  }
  anime(params: Record<string, QueryValue> = {}) {
    return this.get<Paginated<AnimeCardDTO>>("/anime", params);
  }
  animeBySlug(slug: string) {
    return this.get<AnimeDetailDTO>(`/anime/${encodeURIComponent(slug)}`, {
      profileId: this.getProfileId?.() ?? undefined
    });
  }
  search(params: Record<string, QueryValue> = {}) {
    return this.get<Paginated<AnimeCardDTO>>("/search", {
      ...params,
      profileId: params.profileId ?? this.getProfileId?.() ?? undefined
    });
  }
  flags() {
    return this.get<Record<string, boolean>>("/flags");
  }

  // ── Streams ─────────────────────────────────────────────────────────────
  stream(episodeId: number, params: { profileId?: string; audio?: "SUB" | "DUB" } = {}) {
    return this.get<StreamResponseDTO>(`/episodes/${episodeId}/stream`, params);
  }

  // ── Library ─────────────────────────────────────────────────────────────
  watchlist(profileId: string, status?: WatchStatus) {
    return this.get<{ items: WatchlistItemDTO[] }>("/watchlist", { profileId, status });
  }
  addToWatchlist(input: { profileId: string; animeId: number; status?: WatchStatus }) {
    return this.request<{ item: WatchlistItemDTO }>("POST", "/watchlist", input);
  }
  updateWatchlist(id: string, status: WatchStatus) {
    return this.request<{ item: WatchlistItemDTO }>("PATCH", `/watchlist/${id}`, { status });
  }
  removeFromWatchlist(id: string) {
    return this.request<{ ok: true }>("DELETE", `/watchlist/${id}`);
  }
  saveProgress(input: { profileId: string; episodeId: number; positionSec: number; durationSec: number; force?: boolean }) {
    return this.request<{ progress: { positionSec: number; durationSec: number; completed: boolean } }>("POST", "/progress", input);
  }
  continueWatching(profileId: string) {
    return this.get<{ items: ContinueWatchingDTO[] }>("/progress/continue", { profileId });
  }
  clearAnimeProgress(profileId: string, animeId: number) {
    return this.request<{ ok: true }>("DELETE", `/progress${buildQuery({ profileId, animeId })}`);
  }

  // ── Ratings & comments ──────────────────────────────────────────────────
  rate(input: { profileId: string; animeId: number; score: number }) {
    return this.request<{ score: number }>("POST", "/ratings", input);
  }
  comments(animeId: number) {
    return this.get<{ items: CommentDTO[] }>("/comments", { animeId });
  }
  addComment(input: { profileId: string; animeId: number; body: string }) {
    return this.request<{ comment: CommentDTO }>("POST", "/comments", input);
  }
  deleteComment(id: string) {
    return this.request<{ ok: true }>("DELETE", `/comments/${id}`);
  }

  // ── Schedule ────────────────────────────────────────────────────────────
  schedule(params: { week?: string; tz?: string } = {}) {
    return this.get<{ weekStart: string; weekEnd: string; timezone: string; entries: ScheduleEntryDTO[] }>("/schedule", params);
  }
  reminders(profileId: string) {
    return this.get<{ items: { id: string; scheduleEntryId: number }[] }>("/reminders", { profileId });
  }
  addReminder(input: { profileId: string; scheduleEntryId: number }) {
    return this.request<{ reminder: { id: string; scheduleEntryId: number } }>("POST", "/reminders", input);
  }
  removeReminder(profileId: string, scheduleEntryId: number) {
    return this.request<{ ok: true }>("DELETE", `/reminders/${scheduleEntryId}${buildQuery({ profileId })}`);
  }

  // ── Account ─────────────────────────────────────────────────────────────
  notifications() {
    return this.get<{ items: NotificationDTO[] }>("/notifications");
  }
  readNotification(id: string) {
    return this.request<{ ok: true }>("POST", `/notifications/${id}/read`, {});
  }
  readAllNotifications() {
    return this.request<{ ok: true }>("POST", "/notifications/read-all", {});
  }
  pushKey() {
    return this.get<{ publicKey: string | null }>("/push/key");
  }
  subscribePush(input: { endpoint: string; keys: { p256dh: string; auth: string } }) {
    return this.request<{ ok: true }>("POST", "/push/subscribe", input);
  }
  unsubscribePush(endpoint: string) {
    return this.request<{ ok: true }>("DELETE", "/push/subscribe", { endpoint });
  }
  devices() {
    return this.get<{ items: DeviceSessionDTO[] }>("/devices");
  }
  revokeDevice(id: string) {
    return this.request<{ ok: true }>("DELETE", `/devices/${id}`);
  }
  importAnilist(input: { profileId: string; username?: string; token?: string }) {
    return this.request<{ job: ImportJobDTO }>("POST", "/import/anilist", input);
  }
  importMal(input: { profileId: string; xml: string }) {
    return this.request<{ job: ImportJobDTO }>("POST", "/import/mal", input);
  }
  importJobs() {
    return this.get<{ items: ImportJobDTO[] }>("/import");
  }

  // ── Watch party ─────────────────────────────────────────────────────────
  createParty(input: { animeId: number; episodeId?: number | null; profileId: string }) {
    return this.request<{ party: PartyStateDTO }>("POST", "/party", input);
  }
  party(code: string) {
    return this.get<{ party: PartyStateDTO }>(`/party/${encodeURIComponent(code)}`);
  }
  joinParty(input: { code: string; profileId: string }) {
    return this.request<{ party: PartyStateDTO; profileId: string }>("POST", "/party/join", input);
  }
  endParty(code: string, profileId: string) {
    return this.request<{ ok: true }>("POST", `/party/${encodeURIComponent(code)}/end`, { profileId });
  }
  partySocketUrl(code: string, profileId: string): string {
    const absolute = this.baseUrl.startsWith("http")
      ? this.baseUrl
      : typeof window !== "undefined"
        ? `${window.location.protocol}//${window.location.host}${this.baseUrl}`
        : "http://localhost:4000/api";
    const url = new URL(`${absolute.replace(/\/$/, "")}/ws/party/${encodeURIComponent(code)}`);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("profileId", profileId);
    return url.toString();
  }

  // ── Admin ───────────────────────────────────────────────────────────────
  adminStats() {
    return this.get<AdminStatsDTO>("/admin/stats");
  }
  adminAnime(params: Record<string, QueryValue> = {}) {
    return this.get<Paginated<AnimeCardDTO>>("/admin/anime", params);
  }
  adminAnimeDetail(id: number) {
    return this.get<{ anime: AnimeDetailDTO }>(`/admin/anime/${id}`);
  }
  adminCreateAnime(input: Record<string, unknown>) {
    return this.request<{ anime: AnimeCardDTO }>("POST", "/admin/anime", input);
  }
  adminUpdateAnime(id: number, input: Record<string, unknown>) {
    return this.request<{ anime: AnimeCardDTO }>("PATCH", `/admin/anime/${id}`, input);
  }
  adminDeleteAnime(id: number) {
    return this.request<{ ok: true }>("DELETE", `/admin/anime/${id}`);
  }
  adminCreateSeason(animeId: number, input: { number: number; title: string; synopsis?: string | null }) {
    return this.request<{ season: { id: number; number: number; title: string } }>("POST", `/admin/anime/${animeId}/seasons`, input);
  }
  adminCreateEpisode(animeId: number, input: Record<string, unknown>) {
    return this.request<{ episode: EpisodeDTO }>("POST", `/admin/anime/${animeId}/episodes`, input);
  }
  adminUpdateEpisode(id: number, input: Record<string, unknown>) {
    return this.request<{ episode: EpisodeDTO }>("PATCH", `/admin/episodes/${id}`, input);
  }
  adminDeleteEpisode(id: number) {
    return this.request<{ ok: true }>("DELETE", `/admin/episodes/${id}`);
  }
  adminReplaceChapters(id: number, chapters: { kind: string; title: string; startSec: number; endSec?: number | null }[]) {
    return this.request<{ chapters: unknown[] }>("PUT", `/admin/episodes/${id}/chapters`, { chapters });
  }
  adminQueueMedia(episodeId: number, input: { providerId?: string; sourceUrl?: string; storageKey?: string; audioMode?: "SUB" | "DUB" }) {
    return this.request<{ jobId: string }>("POST", `/admin/episodes/${episodeId}/media`, input);
  }
  adminPresign(input: { filename: string; contentType: string; kind?: "artwork" | "media" }) {
    return this.request<{ uploadUrl: string; publicUrl: string; key: string; method: "PUT" }>("POST", "/admin/uploads/presign", input);
  }
  adminProviders() {
    return this.get<{ items: ProviderInfoDTO[] }>("/admin/providers");
  }
  adminUpdateProvider(id: string, input: Record<string, unknown>) {
    return this.request<{ provider: ProviderInfoDTO }>("PATCH", `/admin/providers/${id}`, input);
  }
  adminCheckProvider(id: string) {
    return this.request<{ provider: ProviderInfoDTO }>("POST", `/admin/providers/${id}/check`, {});
  }
  adminUsers() {
    return this.get<{ items: AdminUserDTO[] }>("/admin/users");
  }
  adminUpdateUser(id: string, input: { role: "USER" | "ADMIN" }) {
    return this.request<{ ok: true }>("PATCH", `/admin/users/${id}`, input);
  }
  adminFlags() {
    return this.get<{ items: FeatureFlagDTO[] }>("/admin/flags");
  }
  adminSetFlag(key: string, input: { enabled: boolean; description?: string }) {
    return this.request<{ flag: FeatureFlagDTO }>("PUT", `/admin/flags/${encodeURIComponent(key)}`, input);
  }
  adminAudit(limit = 100) {
    return this.get<{ items: AuditLogDTO[] }>("/admin/audit", { limit });
  }
}

export function createClient(options: SsaClientOptions = {}): SsaClient {
  return new SsaClient(options);
}
