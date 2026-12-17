# SSA API Reference

Base URL: `http://localhost:3000/api` (through Caddy) or `http://localhost:4000/api` (direct).

All request/response bodies are JSON. DTOs and zod input schemas live in `packages/shared` (`types.ts`, `schemas.ts`) and every route is wrapped by the typed `SsaClient` in `packages/shared/src/client.ts`.

## Conventions

- **Auth**: cookie based. `POST /auth/login` (or `/auth/signup`) sets an httpOnly `ssa_token` access JWT (15 min) and `ssa_refresh` refresh token (30 days, hashed in `Session`, rotated on refresh). Clients may also send `Authorization: Bearer <accessToken>`. `POST /auth/refresh` rotates the pair; `POST /auth/logout` revokes the session.
- **Profile scope**: endpoints returning per-viewer data take `?profileId=<id>`. Ownership is verified server-side (`assertProfileOwnership`).
- **Errors**: `{ "error": { "code": "machine_code", "message": "Human readable" } }` with proper HTTP status (`400 invalid_request`, `401 unauthenticated`, `403 forbidden`, `404 *_not_found`, `409 conflict`, `429 rate_limited`, `503 unavailable`).
- **Caching**: public catalog responses set `Cache-Control` and ETag; watch/document routes use `Cache-Control: no-store` where personal data is involved.
- **Rate limits**: auth endpoints and comment/rating writes are rate limited per IP/user via Redis.

## Health

| Method | Path | Notes |
|---|---|---|
| `GET` | `/healthz` | `{ checks: { database, redis, search }, healthy }` dependency summary |
| `GET` | `/readyz` | database probe: `{ ready: true }` or `503 { ready: false }` |

## Auth (`routes/auth.ts`)

| Method | Path | Body / Query | Response |
|---|---|---|---|
| `POST` | `/auth/signup` | `{ email, password, displayName }` | sets cookies, `{ user }` |
| `POST` | `/auth/login` | `{ email, password }` | sets cookies, `{ user }` |
| `POST` | `/auth/refresh` | refresh cookie | rotates cookies, `{ user }` |
| `POST` | `/auth/logout` | — | clears cookies, `{ ok: true }` |
| `GET` | `/auth/oauth/providers` | — | `{ items: [{ id: "google" \| "discord", enabled }] }` |
| `POST` | `/auth/oauth` | `{ provider, ... }` | OAuth exchange when configured, otherwise `400 oauth_disabled` |
| `GET` | `/auth/me` | — | `{ user }` (with profiles) or 401 |
| `PATCH` | `/auth/me` | `{ displayName?, theme?, settings? }` | `{ user }` |
| `DELETE` | `/auth/me` | — | deletes the account and cascades, `{ ok: true }` |

## Profiles (`routes/profiles.ts`)

| Method | Path | Body | Response |
|---|---|---|---|
| `GET` | `/profiles` | — | `{ items: ProfileDTO[] }` |
| `POST` | `/profiles` | `{ name, avatar, isKids?, maxAgeRating?, pin? }` | `{ profile }` |
| `PATCH` | `/profiles/:id` | same fields, optional `pin` (set/clear) | `{ profile }` |
| `DELETE` | `/profiles/:id` | — | `{ ok: true }` |
| `POST` | `/profiles/:id/verify-pin` | `{ pin }` | `{ ok: true }` or `403 invalid_pin` |

Profile names are short display labels; kids profiles may set a 4-digit PIN and a `maxAgeRating` ceiling. The demo account ships with one main profile and one kids profile (PIN `1234`).

## Catalog (`routes/catalog.ts`)

### `GET /home/rows`

Returns `HomeRowsDTO`: `{ hero, popular, newOnSsa, simulcast, topRated, genres }` (cached 30 s in Redis). Each hero entry is an `AnimeCardDTO` plus `synopsis` and `altTitles`.

### `GET /genres`

`{ items: [{ id, name, slug }] }`.

### `GET /anime`

Query (validated by `animeQuerySchema`):

| Param | Values |
|---|---|
| `q` | free text (matches title, alt titles, studio, genres) |
| `genre` | genre slug (repeatable or comma separated) |
| `season` | `WINTER \| SPRING \| SUMMER \| FALL` |
| `year` | integer |
| `audio` | `SUB \| DUB` |
| `status` | `AIRING \| FINISHED \| UPCOMING` |
| `sort` | `popular \| rating \| newest \| az \| season` |
| `page`, `perPage` | pagination (max 50 per page) |
| `profileId` | applies kids age ceiling when the profile is a kids profile |

Response: `{ items: AnimeCardDTO[], page, perPage, total, totalPages, hasMore }`. Uses Meilisearch when available and falls back to Prisma.

### `GET /search`

Query: `q` (required), plus `genre`, `season`, `year`, `audio`, `sort`, `page`, `perPage`, `profileId`. Response includes `{ items, total, page, totalPages, tookMs, source: "meili" \| "postgres" }`. Zero-result and single-result behaviour is handled client-side for instant navigation.

### `GET /anime/:slug`

Response: `{ anime: AnimeDetailDTO }` — card fields + `synopsis`, `altTitles`, `studio`, `seasons[].episodes[]` (with `chapters`, `progress` when `profileId` is supplied, `arc`, `isFiller`, `audioMode`), `related`, `userRating`.

### `GET /anime/id/:id/episodes`

Episode list for admin/editor use without the full detail payload.

### `GET /schedule`

Query: `week` (ISO date inside target week, optional), `tz` (IANA timezone, default UTC), `profileId` (kids filtering).

Response: `{ weekStart, weekEnd, timezone, entries: [{ id, animeId, slug, title, poster, genres, episodeNumber, episodeTitle, airAt }] }`.

### `GET /flags`

`{ items: [{ key, enabled, description }] }` — public feature flag snapshot.

### `GET /stats`

`{ anime: number, episodes: number, users: number }` public counters (no PII).

### Comments & ratings

| Method | Path | Body / Query | Response |
|---|---|---|---|
| `GET` | `/comments?animeId=&page=` | — | `{ items: [{ id, animeId, profileId, profileName, avatar, body, createdAt }], total }` |
| `POST` | `/comments` | `{ animeId, profileId, body }` | `201 { comment }` |
| `DELETE` | `/comments/:id` | — | `{ ok: true }` (author or admin) |
| `POST` | `/ratings` | `{ animeId, profileId, score }` (1–10) | `{ rating: { score }, animeRatingAvg }` |

## Streams (`routes/streams.ts`)

### `GET /episodes/:id/stream?audio=SUB|DUB`

Resolves the playable stream for an episode.

Response `StreamResponseDTO`:

```json
{
  "episodeId": 12,
  "provider": "demo",
  "external": false,
  "embedUrl": null,
  "audioMode": "DUB",
  "requestedAudio": "DUB",
  "audioFallback": false,
  "availableAudio": ["DUB", "SUB"],
  "variants": [{ "quality": "auto", "bandwidth": 0, "url": "http://localhost:3000/api/streams/asset?e=12&p=demo&q=auto&src=...&exp=...&sig=..." }],
  "subtitles": [{ "label": "English", "lang": "en", "src": "/demo-subs/ssa-sample-en.vtt", "default": true, "kind": "subtitles" }],
  "chapters": [{ "kind": "recap", "title": "Previously on", "startSec": 0, "endSec": 24 }],
  "intro": { "start": 24, "end": 114 },
  "outro": { "start": 1380, "end": 1440 },
  "expiresAt": "2026-12-16T18:00:00.000Z"
}
```

- `audioMode` is the track actually resolved. When the requested track is absent, `audioFallback` is `true` and `audioMode` is the closest available option (the client shows a toast and badge).
- Cached in-process for 20 s per `episodeId:requestedAudio`.
- Errors: `404 episode_not_found`, `409 no_source`, `503 source_unavailable`.

### `GET /streams/asset?e=&p=&q=&src=&exp=&sig=`

Verifies the HMAC signature (`HMAC-SHA256(JWT_SECRET, "e\np\nq\nsrc\nexp")`, base64url) and redirects (`302`) to the decoded upstream URL. Expired or tampered links return `403 invalid_signature`. URLs expire after 7 200 s (`STREAM_TTL_SECONDS`).

## Library (`routes/library.ts`) — all require auth

| Method | Path | Body / Query | Response |
|---|---|---|---|
| `GET` | `/watchlist?profileId=&status=` | — | `{ items: WatchlistItemDTO[] }` |
| `POST` | `/watchlist` | `{ profileId, animeId, status? }` | `201 { item }` |
| `PATCH` | `/watchlist/:id` | `{ status }` | `{ item }` |
| `DELETE` | `/watchlist/:id` | — | `{ ok: true }` |
| `POST` | `/progress` | `{ profileId, episodeId, animeId?, positionSec, durationSec }` | `{ progress }`; computes `completed` at ≥ 92 % |
| `GET` | `/progress/continue?profileId=&limit=` | — | `{ items: ContinueWatchingDTO[] }` (most recent incomplete per title, with next-episode pointer) |
| `DELETE` | `/progress?profileId=&episodeId=` or `animeId=` | — | `{ ok: true }` |
| `GET` | `/reminders?profileId=` | — | `{ items: [{ id, scheduleEntryId }] }` |
| `POST` | `/reminders` | `{ profileId, scheduleEntryId }` | `201 { reminder }` |
| `DELETE` | `/reminders/:scheduleEntryId?profileId=` | — | `{ ok: true }` |
| `GET` | `/notifications` | — | `{ items: NotificationDTO[], unread: number }` |
| `POST` | `/notifications/:id/read` | — | `{ ok: true }` |
| `POST` | `/notifications/read-all` | — | `{ ok: true }` |
| `GET` | `/push/key` | — | `{ publicKey: string \| null }` |
| `POST` | `/push/subscribe` | `{ endpoint, keys: { p256dh, auth } }` | `{ ok: true }` |
| `DELETE` | `/push/subscribe` | `{ endpoint }` | `{ ok: true }` |
| `GET` | `/devices` | — | `{ items: SessionDTO[] }` active sessions |
| `DELETE` | `/devices/:id` | — | revokes a session, `{ ok: true }` |
| `GET` | `/import` | — | `{ items: ImportJobDTO[] }` |
| `POST` | `/import/anilist` | `{ username }` | `202 { job }` queued to the worker |
| `POST` | `/import/mal` | `{ username }` | `202 { job }` queued to the worker |

## Watch party (`routes/party.ts` + `services/party.ts`)

| Method | Path | Body / Query | Response |
|---|---|---|---|
| `POST` | `/party` | `{ profileId, animeId, episodeId? }` | `201 { party: PartyDTO }` (six-character code, host) |
| `POST` | `/party/join` | `{ profileId, code }` | `{ party }` |
| `GET` | `/party/:code` | — | `{ party }` (members, messages, playback state) |
| `POST` | `/party/:code/end` | — | host only, `{ ok: true }` |
| `GET` (upgrade) | `/ws/party/:code` | `?profileId=` | WebSocket channel for the room |

WebSocket protocol (JSON frames):

- Client → server: `{ type: "chat", body }`, `{ type: "reaction", emoji }`, `{ type: "sync", isPlaying, positionSec }` (host only), `{ type: "episode", episodeId }` (host only), `{ type: "resync" }`.
- Server → client: `{ type: "state", party }` (on join and after every mutation), `{ type: "chat", message }`, `{ type: "reaction", emoji, displayName }`, `{ type: "sync", isPlaying, positionSec }`, `{ type: "episode", episodeId }`, `{ type: "ended" }`.

## Admin (`routes/admin.ts`) — require `role = ADMIN`

Every mutation writes an `AuditLog` row (`userId`, `action`, `entity`, `entityId`, `meta`).

| Method | Path | Body / Query | Response |
|---|---|---|---|
| `GET` | `/admin/stats` | — | `{ anime, seasons, episodes, users, variants, processing, failed, providers, comments, watchParties }` |
| `GET` | `/admin/anime` | `q`, `page`, `perPage`, `sort` | `{ items: AnimeCardDTO[], total, page, totalPages, hasMore }` |
| `GET` | `/admin/anime/:id` | — | `{ anime: AnimeDetailDTO }` with `variants[]` on every episode |
| `POST` | `/admin/anime` | `adminAnimeSchema` (`slug`, `title`, `synopsis`, `poster`, `banner`, `year`, `season`, `status`, `ratingAvg`, `ageRating`, `audioModes`, `popularity`, `studioName?`, `genres?`, `altTitles?`) | `201 { anime: AnimeCardDTO }` |
| `PATCH` | `/admin/anime/:id` | partial `adminAnimeSchema` | `{ anime }` |
| `DELETE` | `/admin/anime/:id` | — | cascades, `{ ok: true }` |
| `POST` | `/admin/anime/:animeId/seasons` | `{ number, title, synopsis? }` | `201 { season }` |
| `POST` | `/admin/anime/:animeId/episodes` | `{ seasonId, number, title, synopsis?, durationSec?, thumb?, airDate?, arc?, isFiller?, audioMode? }` | `201 { episode }` |
| `PATCH` | `/admin/episodes/:id` | partial of the above | `{ episode }` |
| `DELETE` | `/admin/episodes/:id` | — | `{ ok: true }` |
| `PUT` | `/admin/episodes/:id/chapters` | `{ chapters: [{ kind: "intro"\|"recap"\|"chapter"\|"credits", title, startSec, endSec? }] }` | replaces all chapters, `{ chapters }` |
| `POST` | `/admin/episodes/:id/media` | `{ providerId?, sourceUrl?, storageKey?, audioMode? }` | creates a PROCESSING variant and enqueues the transcode job, `{ jobId, variantId }` |
| `POST` | `/admin/uploads/presign` | `{ filename, contentType, kind?: "artwork"\|"media" }` | `{ uploadUrl, publicUrl, key, method: "PUT" }` (15 min expiry, 5 GB max) |
| `GET` | `/admin/providers` | — | `{ items: ProviderInfoDTO[] }` (`id`, `label`, `kind`, `enabled`, `external`, `config`, `healthy`, `lastCheckedAt`, `episodeCount`) |
| `PATCH` | `/admin/providers/:id` | `{ label?, enabled?, external?, config? }` | `{ provider }`; invalidates provider registry + stream cache |
| `POST` | `/admin/providers/:id/check` | — | runs `healthCheck()`, updates `healthy`/`lastCheckedAt`, `{ provider }` |
| `GET` | `/admin/users` | — | `{ items: AdminUserDTO[] }` (`id`, `email`, `displayName`, `role`, `createdAt`, `profiles[]`, `watchItems`) |
| `PATCH` | `/admin/users/:id` | `{ role: "USER"\|"ADMIN" }` | `{ user }` (cannot demote the last admin) |
| `GET` | `/admin/flags` | — | `{ items: FeatureFlagDTO[] }` |
| `PUT` | `/admin/flags/:key` | `{ enabled, description? }` | upserts, `{ flag }` |
| `GET` | `/admin/audit` | `limit` (default 50, max 200) | `{ items: AuditLogDTO[] }` newest first |

## Shared types & client

`packages/shared/src/client.ts` exposes `new SsaClient({ baseUrl, token?, fetch? })` with a method for every route above (e.g. `home()`, `browse(params)`, `anime(slug, profileId?)`, `search(params)`, `stream(episodeId, { audio })`, `login(input)`, `updateProgress(input)`, `watchlistAdd(input)`, `adminQueueMedia(episodeId, input)`, `adminSetFlag(key, input)`). Browser apps construct it with `baseUrl: "/api"` and a token getter; Next server components use `createServerClient()` pointed at `API_URL` and forward the request cookies for authenticated reads.

`packages/shared/src/schemas.ts` holds the matching zod schemas (`animeQuerySchema`, `loginSchema`, `signupSchema`, `profileSchema`, `progressSchema`, `streamQuerySchema`, `adminAnimeSchema`, `adminSeasonSchema`, `adminEpisodeSchema`, `adminMediaSchema`, `adminPresignSchema`, `adminProviderUpdateSchema`, `adminFlagSchema`, `chapterInputSchema`, `commentSchema`, `ratingSchema`, `partyCreateSchema`, `partyJoinSchema`, …). The API validates every body and query with these schemas via `parseInput` and returns the standard error envelope on failure.
