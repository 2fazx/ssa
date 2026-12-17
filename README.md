# SSA — free, ad-free anime streaming

SSA is a complete streaming platform: a native Windows desktop app plus a pnpm + Turborepo web monorepo. No ads, no paywall, no trackers, no telemetry.

**Download:** the latest Windows build is on the [Releases page](https://github.com/2fazx/ssa/releases/latest) (`SSA.exe` + `SHA256SUMS.txt`). Repository: <https://github.com/2fazx/ssa>.

- **Windows desktop app** (`desktop/`, deliverable `dist/SSA.exe`) — Rust + Tauri 2 app: the Rust core owns the live AniList catalog, the Miruro-only resolver, the token-gated HLS relay, state storage, the PIN vault and a taste engine (insights, ranked "For you" shelf, search scoring); plain HTML/CSS/JS renders it. 25 themes, backdrop presets, avatar gallery, tabbed settings, kids profiles with salted+hashed PIN, offline state. No Docker, Node or server at runtime.
- **Viewer web app** (`apps/web`) — Next.js 15 App Router, home hero + rows, browse, series detail, custom hls.js player, search, watchlist, schedule, news, watch party, profiles with PIN, account center, offline downloads, PWA.
- **Admin console** (`apps/admin`) — Next.js 15 under `/admin`: dashboard, catalog CRUD, chapter editor, media queue + presigned S3 uploads, providers, users/roles, flags, audit log.
- **API** (`apps/api`) — Fastify 5, Prisma 6 + Postgres 16, Redis 7, Meilisearch, Argon2id + JWT cookie sessions with rotating refresh tokens, password reset, CSRF and security headers, signed stream URLs, WebSocket watch parties.
- **Worker** (`apps/worker`) — BullMQ + FFmpeg HLS transcode, catalog imports, reminders, web push, SSRF-guarded source downloads.
- **Seed** (`seed/`) — 24 original titles, 576 episodes, demo art, subtitles and avatars. Accounts are created from required environment variables (no baked-in credentials).

## Run it

### Desktop (Windows)

Run `dist/SSA.exe`. That's it — standalone, no server required. Source, build and test notes live in [`desktop/README.md`](desktop/README.md).

Release builds: push a `v*` tag (for example `git tag v1.0.0 && git push origin v1.0.0`). `.github/workflows/release-windows.yml` builds `dist/SSA.exe` on `windows-latest`, smoke-tests that it launches, attaches it with `SHA256SUMS.txt` to the GitHub release and uploads the workflow artifact. Locally, `pnpm build:exe` (or `node desktop/scripts/build-exe.mjs`) builds and copies the binary with its SHA-256.

### Web stack (Docker Compose)

```bash
cp .env.example .env      # fill REQUIRED secrets and seed emails/passwords
docker compose up --build -d
docker compose --profile tools run --rm seed
# open https://localhost:3443  (admin: https://localhost:3443/admin)
```

The seeded catalog plays through the demo provider (public sample streams), and production configuration refuses that provider on purpose. For a local demo with playable episodes, add the demo overlay — it runs the API in `test` mode with `PROVIDER_DEMO_ENABLED=true` and changes nothing else:

```bash
docker compose -f docker-compose.yml -f docker-compose.demo.yml up --build -d
docker compose -f docker-compose.yml -f docker-compose.demo.yml --profile tools run --rm seed
```

A real production deployment keeps `PROVIDER_DEMO_ENABLED=false` and serves episodes uploaded as owned media through the admin console (S3/MinIO + FFmpeg worker). CI's Playwright job runs the demo overlay.

There are no default passwords or secrets: Compose refuses to start until required variables are set, and the API refuses to boot in production with placeholders or plain-HTTP origins. Full details, environment table and security behaviour are in [`docs/deploy.md`](docs/deploy.md) and [`SECURITY-AUDIT.md`](SECURITY-AUDIT.md).

### Web stack (local dev)

```bash
pnpm install
docker compose up -d postgres redis meilisearch minio minio-init
pnpm --filter @ssa/api exec prisma generate --schema ../../prisma/schema.prisma
pnpm --filter @ssa/api exec prisma db push --schema ../../prisma/schema.prisma
pnpm seed
pnpm dev
```

## Accounts

No credentials are hardcoded. The seed reads `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_DEMO_EMAIL`, `SEED_DEMO_PASSWORD` (passwords ≥ 12 characters). The kids profile PIN is random unless `SEED_KIDS_PIN` is set.

## Repository layout

```
ssa/
  desktop/          Tauri 2 Windows app (Rust core in src-tauri/src/, UI in ui/) — built to dist/SSA.exe
  apps/web/         Next.js viewer
  apps/admin/       Next.js admin console (/admin)
  apps/api/         Fastify API
  apps/worker/      BullMQ workers (transcode, ingest, notifications)
  packages/shared/  DTOs, zod schemas, API client, sanitizers
  packages/ui/      Shared React components and CSS
  packages/providers/ Demo/public-domain stream registry
  prisma/           Postgres schema
  seed/             Catalog + demo data seeder
  tests/e2e/        Playwright suite
  docs/             Architecture, API, deploy notes
  SECURITY-AUDIT.md Checklist, fixes, evidence and known gaps
  dist/             SSA.exe (+ release SHA256SUMS.txt)
  .github/          CI (ci.yml) and Windows release workflow (release-windows.yml)
```

## Verification

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm e2e   # stack running + seeded; set E2E_* or SEED_* credentials
```

CI (`.github/workflows/ci.yml`) runs two jobs on every push to `main`:
- **verify** — gitleaks (working tree + history), frozen install, `pnpm audit --audit-level high`, Prisma generate, lint, typecheck, test, build.
- **e2e** — builds the compose stack with `docker-compose.demo.yml` (real Caddy TLS, Postgres, Redis, Meilisearch, MinIO, API, worker, web, admin), seeds it, installs Playwright Chromium and runs the 19-test suite against `https://localhost:3443`.

`.github/workflows/release-windows.yml` builds `dist/SSA.exe` on `windows-latest` with the Rust MSVC toolchain, smoke-tests it, uploads the artifact, and publishes a GitHub Release with `SSA.exe` + `SHA256SUMS.txt` when a `v*` tag is pushed.
