# SSA Architecture

SSA is a pnpm + Turborepo monorepo that ships a free, ad-free anime streaming product: a Crunchyroll-grade viewer app, a separate operator console, a Fastify API, a BullMQ worker, and a static seed package. Everything is wired to run with one `docker compose up`.

## Topology

```
                    ┌─────────────────────────────────────────────┐
  browser ────────▶ │ Caddy :3000                                 │
                    │  /api/*  → api:4000                         │
                    │  /admin* → admin:3001                       │
                    │  default → web:3000                         │
                    └───────┬───────────────┬──────────────┬──────┘
                            │               │              │
                          web             admin           api
                     (Next 15, :3000)  (Next 15, :3001)  (Fastify 5, :4000)
                                                          │
                        ┌──────────────┬──────────────────┼─────────────────┐
                        ▼              ▼                  ▼                 ▼
                   Postgres 16     Redis 7         Meilisearch 1.11    MinIO / S3
                   (Prisma 6)     queues/cache    (instant search)    (owned media)
                                       │
                                       ▼
                                     worker
                            (BullMQ + FFmpeg 7: transcode, ingest,
                             reminders, notifications)
```

- **Caddy** is the single public origin. It serves the viewer app at `/`, the API under `/api/*`, and the admin console under `/admin/*` (the admin app is built with `basePath: "/admin"`).
- **web** (`apps/web`) is the Next.js 15 App Router viewer: home rows, browse, series detail, custom HLS player, search, watchlist, schedule, news, watch party, account, auth, downloads and static pages.
- **admin** (`apps/admin`) is a separate Next.js 15 app with its own session provider, login screen, `adm-*` CSS layer, and console pages for the catalog, media, providers, users, feature flags, and audit log.
- **api** (`apps/api`) is Fastify 5 exposing the REST contract in `docs/api.md`, plus a WebSocket endpoint for watch parties. Auth is cookie-based with short-lived JWT access tokens and rotating refresh tokens stored hashed in `Session`.
- **worker** (`apps/worker`) consumes BullMQ queues: FFmpeg 7 transcode runs (240p/360p/480p/720p/1080p HLS ladders written to S3/MinIO), catalog imports, schedule reminders and push notifications.
- **seed** (`seed/`) is a standalone TypeScript package that populates Postgres and Meilisearch with the 24-title SSA Originals demo catalog.

## Monorepo layout

```
apps/
  web/      viewer (Next.js 15)
  admin/    operator console (Next.js 15, basePath /admin)
  api/      Fastify 5 REST + WS
  worker/   BullMQ + FFmpeg worker
packages/
  shared/   DTOs, zod schemas, SsaClient, progress math, Meili filter mapping
  providers/ source providers: Demo, OwnedMedia, External + ResilientProvider
  ui/       design tokens, component primitives, toasts
  config/   shared tsconfig + eslint
prisma/     schema.prisma (single source of the data model)
seed/       database + Meilisearch seeder and demo art generator
docs/       architecture, design-tokens, player, providers, deploy, api
tests/e2e/  Playwright suite
```

## Request path for the viewer

1. Next server components use `apps/web/src/lib/api.ts` (server-side `SsaClient` pointed at `API_URL`) for first paint data: home rows, series detail, initial episode stream.
2. Client components use `apps/web/src/lib/client-api.ts` which calls the same API through `/api` on the public origin. `@ssa/shared` `SsaClient` centralises every route, query string, and DTO type.
3. The watch page resolves the initial stream **on the server** (`initialStream` / `initialAudio` props). That removes the old "warming up stream" round trip: the player mounts with a signed manifest already in hand, and `apps/web/src/lib/stream-cache.ts` (5 min TTL, 24-entry LRU, in-flight dedupe) serves the next/previous episode prefetches from memory.

## Data model (Postgres 16 / Prisma 6)

Canonical schema: `prisma/schema.prisma`. Main aggregates:

| Area | Models |
|---|---|
| Identity | `User`, `Profile` (kids flag, age ceiling, optional PIN hash), `Session` |
| Catalog | `Anime`, `Season`, `Episode` (`arc`, `isFiller`, `audioMode`), `Genre`, `Studio`, `AnimeGenre` |
| Playback | `StreamVariant` (per episode, provider, audio track, quality, READY/PROCESSING/FAILED), `ProviderSource`, `Subtitle`, `Chapter` |
| Library | `WatchProgress` (per profile + episode), `WatchlistItem`, `Rating`, `Comment`, `Notification`, `PushSubscription`, `Reminder` |
| Live | `ScheduleEntry`, `WatchParty`, `PartyMember`, `PartyMessage` |
| Ops | `ImportJob`, `AuditLog`, `FeatureFlag` |

Notable invariants:

- `StreamVariant.hlsPath` stores a provider-specific reference (for the demo provider: `demo:<streamKey>:<slug>:s<season>:e<episode>`), never a raw public URL. The API resolves it through the provider on every stream request.
- Audio tracks are per-variant (`SUB` / `DUB`). An episode with both tracks has two READY rows.
- Progress completion is computed client- and server-side by the shared helper in `packages/shared/src/progress.ts` (>= 92 % counts as completed).

## Stream resolution and caching

`apps/api/src/services/stream.ts` (`resolveEpisodeStream`):

1. Reads the episode with `subtitles`, `chapters` and READY `variants` including their provider rows.
2. Filters to enabled providers, computes `availableAudio`, and selects the requested track or falls back to the closest available one. The response carries `audioMode` (effective), `requestedAudio`, `audioFallback`, and `availableAudio` so the client can surface "Dub not ready for this episode" instead of silently breaking.
3. Orders providers DEMO → OWNED_MEDIA → EXTERNAL and tries each until one resolves.
4. Wraps every variant URL as a short-lived HMAC-signed `/api/streams/asset` URL (`e`, `p`, `q`, `src`, `exp`, `sig`). `/api/streams/asset` re-verifies the signature and 302-redirects to the upstream manifest; real URLs never appear in page HTML.
5. Memoises the `StreamResponseDTO` for 20 s per `episodeId:requestedAudio`. `invalidateStreamCache()` runs on any admin provider or media change.

On the client, `apps/web/src/lib/stream-cache.ts` keeps resolved streams for 5 minutes and dedupes in-flight requests. `WatchClient` prefetches the next and previous episodes during idle time (and the DUB track of the next episode when the viewer is on SUB and a dub exists). When a viewer prefers DUB, `usePlayerPrefs.preferredAudio` persists that choice and the server page requests the DUB track first; switching audio mid-episode reloads the stream and resumes at the current position.

## Provider layer

`packages/providers` defines `SourceProvider` and three implementations (`DemoProvider`, `OwnedMediaProvider`, `ExternalProvider`) plus `ResilientProvider` (timeout, retry with backoff, circuit breaker, response cache). Rows in `ProviderSource` are instantiated by `buildRegistry`. Details in `docs/providers.md`.

## Security posture

- **No ads, no trackers, no telemetry**: no third-party scripts on any page; the watch route sends a `script-src 'self'` CSP.
- `sanitizeAds` in `@ssa/shared` strips ad markers and discontinuities from external payloads; external providers only render in sandboxed iframes.
- Passwords and kids PINs are Argon2id (`memoryCost 19456`, `timeCost 2`, `parallelism 1`). Refresh tokens are stored as SHA-256 hashes, rotated on use, and revocable.
- Admin routes require `role = ADMIN`; every mutation is written to `AuditLog`.
- Signed media URLs expire after two hours and are bound to episode, provider, quality and source.
- `S3` uploads use short-lived presigned PUTs; the admin browser never holds a secret key.

## Frontend conventions

- Server components fetch with `createServerClient()` (`apps/web/src/lib/api.ts`); client components use the shared `api` instance (`apps/web/src/lib/client-api.ts`) and React Query where cache invalidation matters.
- Player and UI preferences persist in Zustand stores (`ssa.playerPrefs`, `ssa.ui`). Session and active profile live in `apps/web/src/lib/session.tsx`.
- All styling flows from tokens in `packages/ui/tokens.css`; component CSS lives in `packages/ui/styles.css` and `apps/web/src/app/globals.css`. The admin app uses a self-contained `adm-*` stylesheet and shares only tokens and toast primitives.

## Build and task graph

Turborepo runs `build`, `lint`, `typecheck`, `test`, `dev`. Workspace packages (`@ssa/shared`, `@ssa/providers`, `@ssa/ui`, `@ssa/config`) are consumed as TypeScript source inside Next's `transpilePackages` and via `tsx`/`tsc` in the API and worker, so there is no separate package build step. Prisma Client is generated in `@ssa/api` (and available to `@ssa/seed` through its own `prisma generate` postinstall step — see `seed/package.json` instructions in `docs/deploy.md`).
