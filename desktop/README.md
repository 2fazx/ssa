# SSA Desktop

The native Windows app for SSA — **Free anime. Zero ads. No paywall.** One standalone `SSA.exe`, no Docker, no Node.js and no server at runtime.

- **Shell:** Rust + Tauri 2 (`src-tauri/`), one WebView2 window loading the bundled plain HTML/CSS/JS UI from `ui/`.
- **Rust core (~4,450 lines across 8 modules, unit tests included):** all network I/O (AniList GraphQL, Miruro resolver, loopback HLS relay), state storage, share PNG saving, the profile PIN vault (`vault.rs` — salted SHA-256 digests, constant-time compare, CSPRNG salt, escalating lockout) and the taste engine (`engine.rs` — profile insights, ranked "For you" recommendations with reasons, catalog search scoring). The webview is a thin renderer over `invoke` commands (`src-tauri/` totals 4,453 lines; the UI's JS incl. generated themes totals 5,855 lines).
- **UI:** no framework and no bundler; scripts load in order from `ui/index.html`. The JS keeps browser-preview mirrors of the PIN and search logic so the page still works without the Tauri bridge; the packaged app always uses the Rust path.
- **Catalog:** live AniList GraphQL (`home`, `search`, `media_detail`, `airing_schedule`) with `isAdult: false`. Titles route as `#/series/a<anilistId>` and `#/watch/a<anilistId>/<season>/<episode>`.
- **Playback:** `resolve_stream` maps the AniList id to Miruro, picks the requested audio track (SUB → softsub preferred, DUB with honest fallback), forwards the per-server Referer/Origin to the local relay, and returns a token-gated loopback HLS URL. If the episode has no playable copy the command returns an explicit error the player shows with a Retry button — never a silent dead stream or a different show.
- **Relay:** `src-tauri/src/proxy.rs` — per-launch 256-bit token, HTTPS-only public targets, DNS-resolved private/loopback/metadata blocklist, redirect cap, playlist rewriting, WebVTT subtitle pass-through.

## Requirements (build)

- Windows 10/11 x64
- Rust stable via [rustup](https://rustup.rs) with a Windows target (`x86_64-pc-windows-msvc`, or `x86_64-pc-windows-gnu` with MinGW binutils on `PATH`)
- Tauri 2 prerequisites: Microsoft C++ Build Tools (MSVC toolchain) and the WebView2 Runtime (already present on Windows 11)
- Node.js 22+ only for the helper scripts (the app itself does not use Node)

## Build

From the repository root:

```bash
node desktop/scripts/build-exe.mjs          # cargo build --release + copy + SHA-256
# or
pnpm build:exe
```

Output: `desktop/src-tauri/target/release/ssa.exe`, copied to `dist/SSA.exe`, with its byte size and SHA-256 printed at the end. Pass extra cargo flags after the script (for example `--offline`) and they are forwarded.

Manual equivalent:

```bash
cargo build --release --manifest-path desktop/src-tauri/Cargo.toml
cp desktop/src-tauri/target/release/ssa.exe dist/SSA.exe
```

The GitHub workflow `.github/workflows/release-windows.yml` runs the same script on `windows-latest` for `v*` tags, smoke-tests that the window stays alive, writes `SHA256SUMS.txt`, and publishes the release asset `SSA.exe`.

## Tests

```bash
cargo test --lib --manifest-path desktop/src-tauri/Cargo.toml --offline
```

Unit tests (27) cover the relay (`proxy.rs`: token compare, CORS origin echo, target validation, DNS blocklist, manifest rewrite, SCTE-35 stripping), the Miruro literal parser (`miruro.rs`: servers/subtitles, ASS sidecars skipped, Origin mirrored from Referer), the PIN vault (`vault.rs`: 4-digit policy, SHA-256 vector, salted records, lockout escalation/cap/cooldown), the taste engine (`engine.rs`: cold start, profile isolation, kids cap, low-rating demotion, known-title exclusion, garbage-row skip, insights totals/streak, progress-snapshot genres, search ranking, exact-title priority) and PNG share-name confinement (`lib.rs`). Live network tests are `#[ignore]`d and run on demand:

```bash
cargo test --lib --manifest-path desktop/src-tauri/Cargo.toml --offline live_miruro -- --ignored --nocapture
cargo test --lib --manifest-path desktop/src-tauri/Cargo.toml --offline live_relay -- --ignored --nocapture
```

On the GNU toolchain use `--lib` (the default `cargo test` target tries to link the `cdylib` test DLL and fails in GNU ld); the release build is unaffected.

## Layout

```
desktop/
  src-tauri/
    src/main.rs      entry point
    src/lib.rs       Tauri setup, CSPRNG, window title, relay state, state_load/save, save_png, reveal_path
    src/anilist.rs   AniList GraphQL commands + resolve_stream
    src/miruro.rs    Miruro watch-page parser, id lookup, track/subtitle selection, bounded scoring
    src/proxy.rs     loopback HLS relay (token gate, SSRF guard, playlist rewrite)
    src/engine.rs    Rust taste engine: taste_engine (insights + ranked recommendations), search_rank
    src/vault.rs     Rust PIN vault: pin_make (salt + SHA-256), pin_check (constant-time compare + lockout)
    src/stream.rs    retired gogoanime/megaplay resolver — parity tests only, not on the playback path
    tauri.conf.json  window, CSP, bundle config
    Cargo.toml       dependencies and release profile
    capabilities/    Tauri capability grants
  ui/
    index.html       shell + SVG sprite + script order
    styles.css       foundation tokens/layout
    css/             themes.css (generated), light.css, views.css, player.css, settings.css, responsive.css
    js/              themes.js (generated), core.js (state, preview mirrors, invoke bridge),
                     live.js, ui.js, views-home.js ("For you" shelf), views-series.js,
                     player.js, views-watch.js, views-misc.js (Account → Taste insights), app.js
    vendor/hls.min.js
    catalog.js       seed/default catalog (generated by scripts/export-data.mjs)
    art/, avatars/, subs/, *.png
  scripts/
    build-exe.mjs    cargo release build → dist/SSA.exe + SHA-256
    build-themes.mjs generator for ui/css/themes.css + ui/js/themes.js (25 themes)
    export-data.mjs  generator for ui/catalog.js from seed/src/data.ts
```

## Runtime data

- State file: `%APPDATA%\SSA\desktop-state.json` (profiles, salted/hashed PINs, progress, watchlist, likes, themes, settings). Max 8 MB; rejected if larger or not a JSON object.
- Tauri commands: `app_info`, `state_load`, `state_save`, `save_png`, `reveal_path`, `home`, `search`, `media_detail`, `airing_schedule`, `resolve_stream` (Rust I/O); `pin_make`, `pin_check` (`vault.rs`); `taste_engine`, `search_rank` (`engine.rs`).
- Saved share cards: `%USERPROFILE%\Pictures\SSA\*.png` (file name sanitised and confined to that folder).
- Window title: `SSA — Free anime. Zero ads.`

## Regenerating assets

```bash
node desktop/scripts/build-themes.mjs
node --experimental-strip-types desktop/scripts/export-data.mjs
```

`themes.js`/`themes.css` are generated from the theme table in `build-themes.mjs`; `catalog.js` is generated from `seed/src/data.ts` and only serves as the offline/seed fallback — the live catalog always comes from AniList.

## Notes

- `--autoplay-policy=no-user-gesture-required` and disabled WebView2 smart-screen/UI features are set in `tauri.conf.json` (`additionalBrowserArgs`).
- CSP is locked down in `tauri.conf.json`: scripts only from self, images only from self/data/blob/AniList CDNs, media only from self/blob/local relay, connections only to self/IPC/relay/AniList.
- The relay token is regenerated on every launch and is never persisted.
- Internet access is needed for the catalog, artwork, streams and subtitles. Offline, cached catalog rows and saved state still render; playback shows an actionable error with Retry.
