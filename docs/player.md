# SSA Player

The player is a custom React + hls.js component (`apps/web/src/components/Player.tsx`) orchestrated by `WatchClient.tsx` and the watch route (`apps/web/src/app/watch/[slug]/page.tsx`). No third-party player, no ads, no tracking.

## Feature set

| Area | What ships |
|---|---|
| Playback | HLS.js 1.5.20 with `startFragPrefetch: true`, native HLS fallback (Safari), `hls.js` error recovery (`networkError` → `startLoad()`, `mediaError` → `recoverMediaError()`), bounded retry counters, manual retry overlay |
| Quality | "Auto" + every resolved level; manual choice pins that level until changed; data-saver cap preference available in settings |
| Speed | 0.5× – 2× in 0.25× steps, persisted |
| Subtitles | WebVTT tracks, on/off/cycling, size (S/M/L/XL), colour, background opacity, outline/edge style, vertical offset; styling applied through `::cue` custom properties |
| Audio | SUB / DUB selector wired to real variants in the API; persisted `preferredAudio`; mid-playback switch reloads the stream and resumes at the current timestamp; graceful toast + "Dub not ready for this episode" badge when a title has no dub track |
| Markers | Skip Intro, Skip Recap, Skip Credits chips driven by `chapters` (`intro`, `recap`, `credits` kinds); keyboard `S` accepts the visible skip; markers come from the server and are also drawn on the seek bar |
| Next episode | End-of-episode countdown overlay with autoplay-next toggle, "Watch now", "Cancel"; server-side prefetch of the next episode stream |
| Resume | Per-profile `WatchProgress` saved on timeupdate (throttled) and on pause/unmount; resume prompt or auto-resume; completion at 92 % via `@ssa/shared` progress math |
| Overlays | Play/pause centre pulse, double-tap ±10 s zones, buffering spinner, error recovery panel, toast live region |
| Browser APIs | Picture-in-Picture, Fullscreen, Screen Wake Lock (re-acquired on visibility change), Remote Playback API (cast button when `video.remote.state` is available), Media Session metadata + action handlers |
| Touch | Tap to toggle chrome, double-tap left/right to seek ±10 s, horizontal drag scrubs, vertical drag adjusts volume/brightness-style gesture; controls sized for 44 px targets |
| Keyboard | Full set below |
| Watch party | `PartyPanel` drives a WebSocket room: host play/pause/seek syncs guests via `syncTo(position, isPlaying)`; chat and floating reactions |
| Persistence | Zustand store `ssa.playerPrefs` (`volume`, `muted`, `speed`, `quality`, `preferredAudio`, `autoplayNext`, `subtitleStyle`, `dataSaver`) |

## Fast start (dub + stream loading)

Three layers work together so pressing play does not wait on a "Warming up stream…" spinner:

1. **Server-resolved first stream** — `apps/web/src/app/watch/[slug]/page.tsx` calls `client.stream(episode.id, { audio })` on the server and passes `initialStream` and `initialAudio` to `WatchClient`. The HTML arrives with a signed manifest already resolved.
2. **Shared API cache** — `resolveEpisodeStream` memoises each `episodeId:audio` response for 20 s and invalidates on admin changes; `assetUrl` signs all variants in one pass.
3. **Client LRU + prefetch** — `apps/web/src/lib/stream-cache.ts` keeps streams for 5 minutes (24 entries), dedupes concurrent fetches, and `WatchClient` prefetches the next and previous episodes during idle (`requestIdleCallback` / timeout fallback). When the viewer is on SUB and the next episode has a dub, the DUB track is prefetched too, so switching audio or advancing an episode is instant.

### Dub selection

- The selected audio preference (`preferredAudio`) is stored in `ssa.playerPrefs` and sent as `?audio=DUB` when navigating between episodes; the server page requests the dub first.
- The API returns `audioMode` (what is actually playing), `requestedAudio`, `audioFallback`, and `availableAudio`. If the dub is missing, playback continues on the original track and the UI shows a toast plus a persistent badge explaining the fallback instead of failing or silently ignoring the preference.
- Mid-episode switches call `onAudioChange`, which reloads the stream for the episode at the current position (`resumeAt`) and remounts the player under key `${episode.id}-${stream.audioMode}` so hls.js never straddles two audio sources.

## Keyboard shortcuts

| Key | Action |
|---|---|
| `Space` / `K` | Play / pause |
| `←` / `→` | Seek −5 s / +5 s |
| `J` / `L` | Seek −10 s / +10 s |
| `↑` / `↓` | Volume +5 % / −5 % |
| `M` | Mute / unmute |
| `F` | Fullscreen |
| `C` | Cycle subtitles |
| `P` | Picture-in-Picture |
| `N` | Next episode |
| `S` | Accept the visible skip chip (intro / recap / credits) |
| `0`–`9` | Jump to 0 %–90 % of the episode |
| `Esc` | Close open menu, otherwise exit fullscreen |

Shortcuts are ignored while typing in an input, textarea or contenteditable element.

## Markers & chapters

Chapters are stored as `Chapter` rows per episode (`kind`: `recap | intro | chapter | credits`, `startSec`, `endSec`). The stream response exposes them plus derived `intro` and `outro` markers. Seed episodes ship:

- Episode 1 of each season: intro 0–90 s, Part A, arc chapter, credits (last 60 s).
- Later episodes: recap 0–24 s, intro 24–114 s, Part A, arc chapter, credits.

The seek bar renders marker segments; skip chips appear while the playhead is inside a marker window and disappear once passed. `S` invokes the same handler as clicking the chip.

## Player state surface

`PlayerHandle` (imperative ref used by `WatchClient` and `PartyPanel`): `seek(sec)`, `play()`, `pause()`, `toggle()`, `getTime()`, `isPaused()`, `syncTo(positionSec, isPlaying)`.

`PlayerProps` (stable contract): `stream` (`StreamResponseDTO`), `episodeId`, `title`, `subtitle`, `poster`, `audioMode`, `preferredAudio`, `availableAudio`, `nextEpisode` (`{ id, title, slug } | null`), `resumeAt`, `onProgress`, `onEnded`, `onNext`, `onAudioChange`, `onError`, `onReady`, `initialPlay`.

## Error handling

- HLS manifest/segment failures retry with the hls.js recovery hooks up to a bounded count before switching to the recoverable error overlay ("Try again").
- Offline/network loss pauses gracefully and resumes when connectivity returns.
- `no_source` (no READY variants for the requested or fallback track) renders a clear error card with a link back to the series page instead of an endless spinner.
- Server-resolved stream failures fall back to a client fetch with the same cache so a transient scheduling miss does not strand the page.
