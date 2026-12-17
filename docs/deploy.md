# Deploying & Running SSA

SSA ships in two shapes:

- **Desktop app (Windows)** — `dist/SSA.exe`, a standalone Tauri 2 build. No Docker, Node.js or server is needed at runtime; `desktop/` is the source of truth (plain HTML/CSS/JS + Rust backend in `desktop/src-tauri`).
- **Web stack (Docker Compose)** — Fastify API, Next.js viewer + admin, worker, Postgres, Redis, Meilisearch, MinIO and Caddy with HTTPS.

## 1. Desktop app

Run `dist/SSA.exe`. State is stored in `%APPDATA%\SSA\desktop-state.json`; profiles, PINs, watchlist and theme preferences persist there.

- Profile PINs are exactly 4 digits and stored as salted SHA-256 digests, never plaintext. The salt keeps the digest out of the state file and failed attempts lock the profile with exponential backoff (5 tries, 30 s doubling up to 15 min). A 4-digit PIN is still low-entropy for anyone with file access; keep kids profiles on a PIN you do not reuse.
- The embedded web UI talks to the internet only through the app's Rust relay: per-launch 256-bit token, HTTPS-only targets, private/loopback/metadata hosts blocked, redirects capped.
- `desktop/` has its own generators: `node desktop/scripts/build-themes.mjs` rebuilds `ui/css/themes.css` + `ui/js/themes.js`, and `node --experimental-strip-types desktop/scripts/export-data.mjs` rebuilds the seed `ui/catalog.js`.

Rebuild from `desktop/` with Cargo (Tauri 2) — see `desktop/README.md` for the exact target and toolchain notes.

## 2. Web stack

### Prerequisites

- Docker Engine / Docker Desktop with Compose v2
- For host-side development only: Node.js 22 and `pnpm` 9.15.5 (`corepack enable`)

### Configure

```bash
cp .env.example .env
# Fill every blank REQUIRED value. Generate secrets with:
#   openssl rand -base64 48   -> JWT_SECRET
#   openssl rand -hex 24      -> POSTGRES_PASSWORD, S3_SECRET_KEY, MEILI_MASTER_KEY
```

There are **no default secrets**. In production the API refuses to boot when `JWT_SECRET`, `DATABASE_URL`, `MEILI_MASTER_KEY`, `S3_*`, `APP_ORIGIN`, `OAUTH_REDIRECT_BASE` or `S3_PUBLIC_URL` use development placeholders or plain `http://`. `docker-compose.yml` uses `${VAR:?message}` so Compose stops immediately when a required value is missing.

Set `APP_ORIGIN=https://ssa.example.com` and `SSA_SITE_ADDRESS=ssa.example.com` for a public deployment; Caddy obtains the certificate automatically and redirects HTTP to HTTPS. Local compose defaults to `https://localhost:3443` using Caddy's internal CA.

### Start

```bash
docker compose up --build -d
docker compose --profile tools run --rm seed
```

The first seed requires `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_DEMO_EMAIL`, `SEED_DEMO_PASSWORD` (passwords ≥ 12 chars, previously published defaults rejected) and optionally `SEED_KIDS_PIN` (a random 6-digit PIN is generated when empty and printed once).

The seeded catalog's episodes point at the demo provider (public sample streams), which production refuses (`PROVIDER_DEMO_ENABLED=false` in `docker-compose.yml`), so a plain production stack will answer `409 no_source` for those episodes until real media is uploaded as owned media. For a local demo or review stack with playable seeded episodes, add the demo overlay:

```bash
docker compose -f docker-compose.yml -f docker-compose.demo.yml up --build -d
docker compose -f docker-compose.yml -f docker-compose.demo.yml --profile tools run --rm seed
```

The overlay only sets `NODE_ENV=test` and `PROVIDER_DEMO_ENABLED=true` on the API. Do not use it for a public deployment. CI's e2e job runs it.

### Services and exposure

| Service | Internal | Public |
|---|---|---|
| Caddy | 80, 443 | `${HTTP_PORT:-8080}`, `${PORT:-3443}` (HTTPS entry point) |
| web / admin / api | 3000 / 3001 / 4000 | via Caddy only |
| postgres / redis / meilisearch / minio | 5432 / 6379 / 7700 / 9000 | internal compose network only |

### TLS & headers

Caddy terminates HTTPS, sends HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options` and `Permissions-Policy`, and redirects every plain-HTTP request. The API sends its own security headers plus HSTS in production; Next.js apps send CSP and related headers. The admin app is `noindex` and framed only by itself.

## 3. Authentication & security behaviour

- **Passwords**: Argon2id. Minimum 8 characters with at least one letter and one digit.
- **Sessions**: short-lived HS256 access JWT (15 min) in a `__Host-` cookie + rotating refresh token in a `__Secure-` cookie scoped to `/api/auth`. Refresh token hashes are stored; replay of a rotated token revokes every session for that user. Access tokens are checked against the session row and `tokenVersion` on every request.
- **Lockout**: 5 failed logins lock the account for 15 minutes (HTTP 429 with `Retry-After`); unknown emails burn equivalent Argon2 work so timing does not reveal accounts. Kids-profile PINs lock after 5 failures.
- **CSRF**: unsafe methods from a browser must carry `Origin` equal to `APP_ORIGIN` (or a non-browser Bearer token). WebSocket upgrades verify `Origin`.
- **CORS**: single configured origin only, credentials enabled.
- **Terms**: signup and OAuth require accepting the Terms (`termsAcceptedAt`, `termsVersion` recorded on the user).
- **Password reset**: `POST /api/auth/password/forgot` (always returns `{ok:true}`) issues a 32-byte random, single-use token valid 30 minutes; only its SHA-256 hash is stored. `POST /api/auth/password/reset` consumes it atomically, updates the password, bumps `tokenVersion` and revokes every session. Set `RESEND_API_KEY` + `MAIL_FROM` for delivery; in development the email body is logged.
- **OAuth**: redirect URI is derived server-side from `OAUTH_REDIRECT_BASE` (`.../google`, `.../discord`); client-supplied redirect URIs are rejected. Verified email required.
- **Uploads**: presigned S3 PUT with content type pinned; only allowlisted artwork/media MIME types and matching extensions are issued. Byte limits are declared in `UPLOAD_RULES` and returned to the admin UI; the S3 PUT signature cannot pin content length, so configure the bucket policy/CORS to enforce the same ceiling. Provider secrets are masked in API responses.
- **Worker SSRF**: media `sourceUrl` must be HTTPS, resolve only to public addresses, carry no embedded credentials, and redirects are re-validated per hop (max 4). `storageKey` is confined to `media/uploads/`, `artwork/` or `media/` prefixes.

## 4. Verification

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm e2e   # needs the stack running and seeded; E2E_* or SEED_* credentials in env
```

See `SECURITY-AUDIT.md` for the full checklist, evidence and remaining gaps.
