# SSA Providers

A **provider** turns an episode's stored reference (`StreamVariant.hlsPath`) into playable HLS variants, subtitle tracks, or an external embed. Providers are pluggable rows in the `ProviderSource` table and are wrapped in resilience (timeout, retry, circuit breaker, cache) by `packages/providers`.

## Interfaces

`packages/providers/src/types.ts`:

```ts
interface SourceProvider {
  id: string; label: string; kind: "DEMO" | "OWNED_MEDIA" | "EXTERNAL";
  capabilities: { search: boolean; episodes: boolean; streams: boolean; subtitles: boolean; external: boolean };
  search(query: string): Promise<ProviderAnime[]>;
  getEpisodes(animeRef: string): Promise<ProviderEpisode[]>;
  resolveStream(episodeRef: string, context?: ProviderContext): Promise<ProviderStream>;
  healthCheck(): Promise<boolean>;
}
```

`ProviderStream` carries `variants: ProviderStreamVariant[]` (`quality`, `bandwidth`, `hlsPath`), `subtitles: ProviderSubtitle[]`, `external`, and `embedUrl`.

## Built-in providers

### 1. DemoProvider (`id: "demo"`, kind `DEMO`)

Backs the seeded catalog using public-domain Blender open movies served as public HLS test streams:

| Stream key | Title | Master playlist | Licence |
|---|---|---|---|
| `big-buck-bunny` | Big Buck Bunny | `https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8` | CC BY 3.0 — Blender Foundation |
| `sintel` | Sintel | `https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8` | CC BY 3.0 — Blender Foundation |

Reference format produced by `demoRef(slug, season, episode, streamKey)` and stored in `StreamVariant.hlsPath`:

```
demo:<streamKey>:<slug>:s<season>:e<episode>
```

`resolveStream` parses the `streamKey`, returns the master playlist as one `auto` variant, and attaches the shared subtitle tracks (`/demo-subs/ssa-sample-en.vtt`, `/demo-subs/ssa-sample-es.vtt`). `streamForSlug` hashes the title slug to pick a stream deterministically.

The demo provider is enabled by default; `PROVIDER_DEMO_ENABLED=false` disables it at registry load in the API.

### 2. OwnedMediaProvider (`id: "owned-media"`, kind `OWNED_MEDIA`)

Serves media you upload yourself. Configuration (provider row JSON, merged over `S3_*` env):

| Key | Env fallback | Meaning |
|---|---|---|
| `endpoint` | `S3_ENDPOINT` | S3-compatible endpoint (MinIO in dev) |
| `region` | `S3_REGION` | Bucket region |
| `bucket` | `S3_BUCKET` | Bucket name |
| `accessKey` / `secretKey` | `S3_ACCESS_KEY` / `S3_SECRET_KEY` | Credentials — API/worker only, never sent to browsers |
| `publicUrl` | `S3_PUBLIC_URL` | Public base URL for emitted segment URLs |
| `forcePathStyle` | `S3_FORCE_PATH_STYLE` | Path-style addressing for MinIO |
| `mediaPrefix` | — (default `media/`) | Key prefix searched for episode manifests |

Layout written by the worker after a transcode job:

```
<mediaPrefix>/<slug>/s<season>/e<episode>/manifest.json
<mediaPrefix>/<slug>/s<season>/e<episode>/<quality>/index.m3u8 + segments
<mediaPrefix>/<slug>/s<season>/e<episode>/subs/<file>.vtt
```

`manifest.json` (`EpisodeManifest`): `{ variants: [{ quality, bandwidth, key }], subtitles: [{ label, lang, key, default?, kind? }], durationSec? }`.

Reference stored in `StreamVariant.hlsPath`: the source storage key (e.g. `media/uploads/<episodeId>-source.mp4`) while `status = PROCESSING`; once the worker finishes it writes the manifest and flips the row to `READY` with the manifest reference. The provider reads the manifest via `GetObject`, emits variants with public URLs, and reports `healthCheck()` via `HeadBucket`.

Queueing a transcode from the admin (episode editor or Media page):

- **Presigned upload** — `POST /api/admin/uploads/presign` returns `{ uploadUrl, key, publicUrl }`; the browser PUTs the file directly to S3/MinIO. Paste the returned key into the episode's media form.
- **Direct URL** — `POST /api/admin/episodes/:id/media` with `sourceUrl` lets the worker download the source itself.

### 3. ExternalProvider (`id: "external-embed"`, kind `EXTERNAL`)

Disabled by default and gated behind the `external_providers` feature flag. Config: `embedTemplate`, which must start with `https://` and contain `{episode}`:

```json
{ "embedTemplate": "https://player.example.com/embed/{episode}" }
```

The returned `embedUrl` is always rendered inside a sandboxed `<iframe>` (`sandbox="allow-scripts allow-same-origin allow-presentation"` plus `referrerPolicy="no-referrer"`), never injected into the page. `healthCheck()` verifies the template is HTTPS.

## Resilience layer

Every provider is wrapped in `ResilientProvider` (`packages/providers/src/sdk.ts`) with these defaults and options:

| Option | Default | Behaviour |
|---|---|---|
| `timeoutMs` | 8000 | Rejects slow calls with `ProviderTimeoutError` |
| `retries` | 2 | Retries transient failures with exponential backoff |
| `backoffMs` | 250 | Base backoff |
| `cacheTtlMs` | 30_000 | Per-call response cache keyed by method + args |
| `failureThreshold` | 3 | Consecutive failures before the circuit opens |
| `resetMs` | 30_000 | Cooldown before a half-open attempt |

While a provider's circuit is open the API skips it (`CircuitOpenError`) and moves to the next provider, so one dead source cannot take down playback.

## Selection order in the API

`apps/api/src/services/stream.ts`:

1. Load READY variants for the episode whose provider is enabled.
2. Pick the requested audio track (`SUB`/`DUB`) or the closest available one; record `availableAudio`, `audioMode`, `requestedAudio`, `audioFallback`.
3. Group variants by provider and order them **DEMO → OWNED_MEDIA → EXTERNAL** (ties broken by variant count).
4. Call `resolveStream` on each provider in order until one succeeds; failures are collected and surfaced as `source_unavailable` if all fail.
5. Return variants with short-lived signed `/api/streams/asset` URLs, plus chapters/markers and subtitles (DB tracks take precedence; provider subtitles used when the DB has none).

## Configuring providers

Admin console → **Providers** (`/admin/providers`): edit label and JSON config, toggle `enabled` / `external`, save, or run a health check. Changes bump `updatedAt`; the API reloads the registry by TTL and clears the stream cache on admin mutations, so changes apply without a restart.

## Adding a provider

1. Implement `SourceProvider` in `packages/providers/src/<name>.ts` and export it from `packages/providers/src/index.ts`.
2. Add its `kind` handling in `instantiateProvider` and `buildRegistry`.
3. Seed or insert a `ProviderSource` row (id, label, kind, config) in `seed/src/index.ts` / via admin SQL.
4. Insert `StreamVariant` rows pointing at the new provider's reference format and mark them `READY`.
5. Optional: add a `PROVIDER_<NAME>_ENABLED` env flag and document config keys here.
