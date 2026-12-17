"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge, EmptyState, Skeleton, useToast } from "@ssa/ui";
import type { AnimeDetailDTO, AudioMode, EpisodeDTO, PartyStateDTO, StreamResponseDTO } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { useSession } from "@/lib/session";
import { usePlayerPrefs } from "@/store/player";
import { fetchStreamCached, peekStream, rememberStream } from "@/lib/stream-cache";
import { downloadEpisode, offlineSupported, readDownloads, subscribeDownloads, type DownloadProgress } from "@/lib/downloads";
import { formatDuration } from "@/lib/format";
import { Player, type PlayerHandle, type PlayerNextEpisode } from "./Player";
import { PartyPanel, type HostSyncSignal } from "./PartyPanel";
import { PlayIcon, PartyIcon, BookmarkIcon, DownloadIcon, TheaterIcon, ShareIcon } from "./icons";

interface FlatEpisode extends EpisodeDTO {
  seasonNumber: number;
}

export interface WatchClientProps {
  anime: AnimeDetailDTO;
  episodeId: number;
  /** Stream resolved on the server so the player never waits on a cold round-trip. */
  initialStream?: StreamResponseDTO | null;
  initialAudio?: AudioMode;
}

export function WatchClient({ anime, episodeId, initialStream = null, initialAudio }: WatchClientProps) {
  const router = useRouter();
  const toast = useToast();
  const { user, profile } = useSession();
  const prefs = usePlayerPrefs();
  const searchParams = useSearchParams();
  const playerRef = useRef<PlayerHandle>(null);

  const episodes = useMemo<FlatEpisode[]>(
    () =>
      anime.seasons
        .slice()
        .sort((a, b) => a.number - b.number)
        .flatMap((season) =>
          season.episodes
            .slice()
            .sort((a, b) => a.number - b.number)
            .map((episode) => ({ ...episode, seasonNumber: season.number }))
        ),
    [anime.seasons]
  );

  const currentIndex = Math.max(
    0,
    episodes.findIndex((episode) => episode.id === episodeId)
  );
  const episode = episodes[currentIndex] ?? null;
  const prevEpisode = currentIndex > 0 ? episodes[currentIndex - 1] ?? null : null;
  const nextEpisode = currentIndex + 1 < episodes.length ? episodes[currentIndex + 1] ?? null : null;

  const hasDub = anime.audioModes.includes("DUB");
  const [audioMode, setAudioMode] = useState<AudioMode>(() => {
    // An explicit ?audio= parameter always wins (share links, direct dub links).
    const explicit = searchParams.get("audio");
    if (explicit === "DUB" && hasDub) return "DUB";
    if (explicit === "SUB") return "SUB";
    // Otherwise honor the viewer's saved choice so a dub preference survives
    // episode changes, reloads and new tabs on a dubbed title.
    const stored = usePlayerPrefs.getState().preferredAudio;
    if (hasDub && (stored === "DUB" || initialAudio === "DUB" || episode?.audioMode === "DUB")) return "DUB";
    return "SUB";
  });
  const [stream, setStream] = useState<StreamResponseDTO | null>(() => {
    if (initialStream && initialStream.episodeId === episodeId) return initialStream;
    if (!episode) return null;
    return peekStream(episode.id, initialAudio ?? (hasDub ? "DUB" : "SUB")) ?? peekStream(episode.id, "SUB") ?? peekStream(episode.id, "DUB");
  });
  const [streamError, setStreamError] = useState<string | null>(null);
  const [streamLoading, setStreamLoading] = useState<boolean>(() => !(initialStream && initialStream.episodeId === episodeId));
  const [resumeAt, setResumeAt] = useState<number | null>(null);
  const fallbackNoticeRef = useRef<string | null>(null);
  const [inWatchlist, setInWatchlist] = useState(false);
  const [watchlistId, setWatchlistId] = useState<string | null>(null);
  const [party, setParty] = useState<PartyStateDTO | null>(null);
  const [hostSync, setHostSync] = useState<HostSyncSignal | null>(null);
  const [floats, setFloats] = useState<{ id: number; emoji: string; left: number }[]>([]);
  const [partyBusy, setPartyBusy] = useState(false);
  const [offlineReady, setOfflineReady] = useState(false);
  const [downloading, setDownloading] = useState<DownloadProgress | null>(null);
  const floatIdRef = useRef(0);
  const streamRef = useRef<StreamResponseDTO | null>(null);
  streamRef.current = stream;

  // Keyed on the resolved track so the player only remounts once the new source is in hand.
  const episodeKey = episode ? `${episode.id}-${stream?.audioMode ?? audioMode}` : "none";

  // A manual audio switch continues from the current playback position.
  useEffect(() => {
    setResumeAt(null);
  }, [episodeId]);

  // Seed the client memo with a server-resolved stream so navigation is instant.
  useEffect(() => {
    if (initialStream && initialStream.episodeId === episodeId) {
      const requested = initialAudio ?? initialStream.audioMode;
      rememberStream(initialStream.episodeId, requested, initialStream);
      rememberStream(initialStream.episodeId, initialStream.audioMode, initialStream);
    }
    // Only on first mount / when the server hands a new episode payload.
  }, [initialStream, initialAudio, episodeId]);

  // Reset audio choice when moving to an episode that does not offer the dub.
  useEffect(() => {
    if (!episode) return;
    if (audioMode === "DUB" && !hasDub) setAudioMode("SUB");
  }, [episode, audioMode, hasDub]);

  // Stream resolution: memory first, network only on a miss. No blanking the
  // player when the next request is already cached.
  useEffect(() => {
    if (!episode) return;
    let alive = true;
    const cached = peekStream(episode.id, audioMode);
    if (cached) {
      setStream(cached);
      setStreamError(null);
      setStreamLoading(false);
    } else {
      setStreamError(null);
      setStreamLoading(true);
    }
    fetchStreamCached(episode.id, audioMode, () => api.stream(episode.id, { profileId: profile?.id, audio: audioMode }))
      .then((response) => {
        if (!alive) return;
        setStream(response);
      })
      .catch((cause) => {
        if (!alive) return;
        setStreamError((cause as Error).message || "Could not load this episode");
      })
      .finally(() => {
        if (alive) setStreamLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [episode, audioMode, profile?.id]);

  // Explain dub fallbacks once per episode instead of failing or staying silent.
  useEffect(() => {
    if (!stream || !stream.audioFallback) return;
    const marker = `${stream.episodeId}:${stream.requestedAudio ?? audioMode}:${stream.audioMode}`;
    if (fallbackNoticeRef.current === marker) return;
    fallbackNoticeRef.current = marker;
    if (stream.requestedAudio === "DUB") {
      toast.toast("The English dub isn't ready for this episode — playing the original audio with subtitles.");
    }
  }, [stream, audioMode, toast]);

  // Warm the neighbouring episodes in the background once playback is settled,
  // so Next/Prev never waits on the API. Runs in the main thread idle window.
  useEffect(() => {
    if (!episode) return;
    if (streamLoading || !stream) return;
    const targets = [nextEpisode, prevEpisode].filter((entry): entry is FlatEpisode => Boolean(entry));
    if (targets.length === 0) return;
    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      for (const target of targets) {
        if (peekStream(target.id, audioMode)) continue;
        void fetchStreamCached(target.id, audioMode, () => api.stream(target.id, { profileId: profile?.id, audio: audioMode })).catch(() => undefined);
      }
      // If this title has a dub and the viewer is on SUB, have the dub ready for the toggle.
      if (hasDub && audioMode === "SUB") {
        const first = targets[0];
        if (first && !peekStream(first.id, "DUB")) {
          void fetchStreamCached(first.id, "DUB", () => api.stream(first.id, { profileId: profile?.id, audio: "DUB" })).catch(() => undefined);
        }
      }
    };
    const idleApi = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number; cancelIdleCallback?: (handle: number) => void };
    let handle: number | undefined;
    let timer: number | undefined;
    if (typeof idleApi.requestIdleCallback === "function") {
      handle = idleApi.requestIdleCallback(run, { timeout: 2500 });
    } else {
      timer = window.setTimeout(run, 1200);
    }
    return () => {
      cancelled = true;
      if (handle !== undefined && typeof idleApi.cancelIdleCallback === "function") idleApi.cancelIdleCallback(handle);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [episode, streamLoading, stream, nextEpisode, prevEpisode, audioMode, hasDub, profile?.id]);

  // Arriving from an invite link: attach to the room as soon as the profile is known.
  const invitedCode = (searchParams.get("party") ?? "").toUpperCase();
  useEffect(() => {
    if (!invitedCode || invitedCode.length !== 6) return;
    if (!profile || party) return;
    let alive = true;
    api
      .joinParty({ code: invitedCode, profileId: profile.id })
      .then(({ party: joined }) => {
        if (alive) setParty(joined);
      })
      .catch((cause) => {
        if (alive) toast.error((cause as Error).message || "Could not join the watch party");
      });
    return () => {
      alive = false;
    };
  }, [invitedCode, profile, party, toast]);

  // Watchlist presence.
  useEffect(() => {
    if (!user || !profile) {
      setInWatchlist(false);
      setWatchlistId(null);
      return;
    }
    let alive = true;
    api
      .watchlist(profile.id)
      .then(({ items }) => {
        if (!alive) return;
        const match = items.find((entry) => entry.anime.id === anime.id) ?? null;
        setInWatchlist(Boolean(match));
        setWatchlistId(match?.id ?? null);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [user, profile, anime.id]);

  // Offline download tracking.
  useEffect(() => {
    if (!episode) return;
    setOfflineReady(readDownloads().some((entry) => entry.episodeId === episode.id));
    return subscribeDownloads((event) => {
      if (event.episodeId !== episode.id) return;
      if (event.phase === "done") {
        setOfflineReady(true);
        setDownloading(null);
        toast.success("Saved for offline viewing");
      } else if (event.phase === "error") {
        setDownloading(null);
        toast.error(event.message || "Download failed");
      } else {
        setDownloading(event);
      }
    });
  }, [episode, toast]);

  const duration = episode?.durationSec ?? 0;
  const startAt =
    resumeAt !== null
      ? resumeAt
      : episode?.progress && !episode.progress.completed
        ? episode.progress.positionSec
        : 0;

  const primaryVariant = useMemo(() => {
    if (!stream || stream.variants.length === 0) return null;
    return [...stream.variants].sort((a, b) => b.bandwidth - a.bandwidth)[0] ?? null;
  }, [stream]);

  const handleProgress = useCallback(
    (positionSec: number, durationSec: number, force?: boolean) => {
      if (!profile || !episode) return;
      if (positionSec < 2) return;
      api
        .saveProgress({ profileId: profile.id, episodeId: episode.id, positionSec, durationSec, force })
        .catch(() => undefined);
    },
    [profile, episode]
  );

  const handleUserSync = useCallback(
    (positionSec: number, isPlaying: boolean) => {
      if (!party) return;
      if (party.hostProfileId !== profile?.id) return;
      setHostSync((current) => ({
        positionSec,
        isPlaying,
        nonce: (current?.nonce ?? 0) + 1
      }));
    },
    [party, profile?.id]
  );

  const handleReaction = useCallback((emoji: string) => {
    floatIdRef.current += 1;
    const id = floatIdRef.current;
    const left = 20 + Math.round(Math.random() * 60);
    setFloats((current) => [...current.slice(-8), { id, emoji, left }]);
    window.setTimeout(() => {
      setFloats((current) => current.filter((entry) => entry.id !== id));
    }, 1500);
  }, []);

  const goToEpisode = useCallback(
    (target: FlatEpisode | null) => {
      if (!target) return;
      router.push(`/watch/${anime.slug}?ep=${target.id}`, { scroll: false });
    },
    [anime.slug, router]
  );

  const handleNext = useCallback(() => {
    if (nextEpisode) goToEpisode(nextEpisode);
  }, [goToEpisode, nextEpisode]);

  const handlePrev = useCallback(() => {
    if (prevEpisode) goToEpisode(prevEpisode);
  }, [goToEpisode, prevEpisode]);

  const toggleWatchlist = async () => {
    if (!user || !profile) {
      router.push(`/login?next=/watch/${anime.slug}${episode ? `?ep=${episode.id}` : ""}`);
      return;
    }
    try {
      if (watchlistId) {
        await api.removeFromWatchlist(watchlistId);
        setWatchlistId(null);
        setInWatchlist(false);
        toast.toast("Removed from watchlist");
      } else {
        const { item } = await api.addToWatchlist({ profileId: profile.id, animeId: anime.id, status: "WATCHING" });
        setWatchlistId(item.id);
        setInWatchlist(true);
        toast.success("Added to watchlist");
      }
    } catch (cause) {
      toast.error((cause as Error).message || "Could not update the watchlist");
    }
  };

  const startParty = async () => {
    if (!user || !profile || !episode) {
      router.push(`/login?next=/watch/${anime.slug}?ep=${episode?.id ?? ""}`);
      return;
    }
    setPartyBusy(true);
    try {
      const { party: created } = await api.createParty({ animeId: anime.id, episodeId: episode.id, profileId: profile.id });
      setParty(created);
      toast.success(`Party ${created.code} created — share the invite`);
    } catch (cause) {
      toast.error((cause as Error).message || "Could not start a watch party");
    } finally {
      setPartyBusy(false);
    }
  };

  const download = async () => {
    if (!episode || !stream) return;
    if (!offlineSupported()) {
      toast.error("This browser does not support offline downloads");
      return;
    }
    if (!user) {
      toast.error("Sign in to save episodes offline");
      return;
    }
    setDownloading({ episodeId: episode.id, phase: "queued", fetched: 0, total: 1 });
    try {
      await downloadEpisode({
        animeSlug: anime.slug,
        animeTitle: anime.title,
        poster: anime.poster,
        episodeId: episode.id,
        episodeNumber: episode.number,
        episodeTitle: episode.title,
        stream
      });
    } catch (cause) {
      setDownloading(null);
      toast.error((cause as Error).message || "Download failed");
    }
  };

  const share = async () => {
    const url = typeof window !== "undefined" ? window.location.href : "";
    try {
      if (navigator.share) await navigator.share({ title: `${anime.title} — ${episode?.title ?? ""}`, url });
      else {
        await navigator.clipboard.writeText(url);
        toast.success("Link copied");
      }
    } catch {
      // dismissed
    }
  };

  if (!episode) {
    return (
      <div className="ssa-container ssa-page">
        <EmptyState
          title="No episodes yet"
          body="This title does not have any published episodes. Check back soon."
          action={
            <Link href={`/series/${anime.slug}`} className="ssa-btn ssa-btn--primary">
              Back to the series
            </Link>
          }
        />
      </div>
    );
  }

  const playerNext: PlayerNextEpisode | null = nextEpisode
    ? {
        id: nextEpisode.id,
        number: nextEpisode.number,
        seasonNumber: nextEpisode.seasonNumber,
        title: nextEpisode.title,
        thumb: nextEpisode.thumb
      }
    : null;

  const hasParty = party !== null;
  const downloadPercent = downloading && downloading.total > 0 ? Math.min(99, Math.round((downloading.fetched / downloading.total) * 100)) : 0;

  return (
    <div className={`ssa-container ssa-watch`}>
      <Link href={`/series/${anime.slug}`} className="ssa-watch__back">
        ← {anime.title}
      </Link>

      <div className={`ssa-watch__layout ${hasParty ? "has-party" : ""} ${prefs.theaterMode && !hasParty ? "is-theater" : ""}`}>
        <div className="ssa-watch__stage">
          <div style={{ position: "relative" }}>
            {streamLoading ? (
              <div className="ssa-player" aria-busy="true" aria-label="Loading video">
                <div className="ssa-player__center">
                  <div className="ssa-player__spinner" />
                </div>
                <div className="ssa-player__top">
                  <div style={{ minWidth: 0 }}>
                    <div className="ssa-player__top-title">{episode.title}</div>
                    <div className="ssa-player__top-sub">S{episode.seasonNumber} E{episode.number}</div>
                  </div>
                </div>
              </div>
            ) : streamError ? (
              <div className="ssa-watch__external" style={{ display: "grid", placeItems: "center", padding: 24 }}>
                <div className="ssa-stack" style={{ justifyItems: "center", textAlign: "center", maxWidth: 420 }}>
                  <h2 style={{ fontSize: 20 }}>Stream unavailable</h2>
                  <p className="ssa-hint">{streamError}</p>
                  <div className="ssa-inline" style={{ justifyContent: "center" }}>
                    <button
                      type="button"
                      className="ssa-btn ssa-btn--primary"
                      onClick={() => {
                        setStreamError(null);
                        setStreamLoading(true);
                        api
                          .stream(episode.id, { profileId: profile?.id, audio: audioMode })
                          .then((response) => {
                            rememberStream(episode.id, audioMode, response);
                            setStream(response);
                          })
                          .catch((cause) => setStreamError((cause as Error).message || "Could not load this episode"))
                          .finally(() => setStreamLoading(false));
                      }}
                    >
                      Try again
                    </button>
                    <Link href={`/series/${anime.slug}`} className="ssa-btn ssa-btn--secondary">
                      Series details
                    </Link>
                  </div>
                </div>
              </div>
            ) : stream && stream.external && stream.embedUrl ? (
              <div className="ssa-watch__external">
                <div className="ssa-banner" style={{ borderRadius: 0, border: 0, borderBottom: "1px solid var(--ssa-border)" }}>
                  <span>
                    This episode is delivered by an external provider ({stream.provider}) in a sandboxed player. SSA&apos;s
                    own player controls are not available for it.
                  </span>
                </div>
                <iframe
                  src={stream.embedUrl}
                  title={`${anime.title} — ${episode.title}`}
                  sandbox="allow-scripts allow-same-origin allow-presentation allow-forms"
                  allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                  referrerPolicy="strict-origin-when-cross-origin"
                  loading="eager"
                />
              </div>
            ) : stream && primaryVariant ? (
              <Player
                key={episodeKey}
                ref={playerRef}
                episodeId={episode.id}
                src={primaryVariant.url}
                poster={episode.thumb}
                title={`${anime.title} — ${episode.title}`}
                subtitle={`S${episode.seasonNumber} E${episode.number}`}
                autoPlay
                startAt={startAt}
                chapters={stream.chapters.length > 0 ? stream.chapters : episode.chapters}
                intro={stream.intro}
                outro={stream.outro}
                subtitles={stream.subtitles}
                audioMode={stream.audioMode}
                audioModes={hasDub ? ["SUB", "DUB"] : ["SUB"]}
                onAudioChange={(mode) => {
                  const position = playerRef.current?.getTime() ?? 0;
                  prefs.set("preferredAudio", mode);
                  setResumeAt(position > 2 ? position : null);
                  setAudioMode(mode);
                }}
                nextEpisode={playerNext}
                onNext={handleNext}
                onPrev={handlePrev}
                hasPrev={Boolean(prevEpisode)}
                onProgress={handleProgress}
                onUserSync={handleUserSync}
                onEnded={() => handleProgress(duration, duration, true)}
              />
            ) : (
              <div className="ssa-watch__external" style={{ display: "grid", placeItems: "center", padding: 24 }}>
                <p className="ssa-hint">No playable stream was returned for this episode.</p>
              </div>
            )}

            {floats.map((entry) => (
              <span key={entry.id} className="ssa-party__float" style={{ left: `${entry.left}%` }} aria-hidden="true">
                {entry.emoji}
              </span>
            ))}
          </div>

          <div className="ssa-watch__title-row">
            <div>
              <h1 className="ssa-watch__title">{episode.title}</h1>
              <p className="ssa-watch__sub">
                <Link href={`/series/${anime.slug}`}>{anime.title}</Link> · S{episode.seasonNumber} E{episode.number} ·{" "}
                {episode.durationSec > 0 ? formatDuration(episode.durationSec) : "—"}
                {episode.isFiller ? " · Filler episode" : ""}
              </p>
              <div className="ssa-inline" style={{ marginTop: 8, gap: 6 }}>
                <Badge tone="age">{anime.ageRating}</Badge>
                <Badge tone={stream?.audioMode === "DUB" ? "dub" : "sub"}>
                  {stream?.audioMode === "DUB" ? "English Dub" : "Original audio · Subtitled"}
                </Badge>
                {stream?.audioFallback && audioMode === "DUB" ? <Badge tone="neutral">Dub not ready for this episode</Badge> : null}
                {episode.arc ? <Badge tone="neutral">{episode.arc}</Badge> : null}
                {episode.isFiller ? <Badge tone="filler">Filler</Badge> : null}
              </div>
            </div>
            <div className="ssa-watch__actions">
              <button type="button" className={`ssa-btn ssa-btn--sm ${inWatchlist ? "ssa-btn--primary" : "ssa-btn--secondary"}`} onClick={() => void toggleWatchlist()}>
                <BookmarkIcon size={16} filled={inWatchlist} /> {inWatchlist ? "In watchlist" : "Watchlist"}
              </button>
              <button type="button" className="ssa-btn ssa-btn--ghost ssa-btn--sm" onClick={() => void share()}>
                <ShareIcon size={16} /> Share
              </button>
              <button type="button" className="ssa-btn ssa-btn--ghost ssa-btn--sm" onClick={() => prefs.toggleTheater()} aria-pressed={prefs.theaterMode}>
                <TheaterIcon size={16} /> Theater
              </button>
              {!hasParty ? (
                <button type="button" className="ssa-btn ssa-btn--ghost ssa-btn--sm" onClick={() => void startParty()} disabled={partyBusy}>
                  <PartyIcon size={16} /> {partyBusy ? "Starting…" : "Watch party"}
                </button>
              ) : null}
              {offlineReady ? (
                <span className="ssa-chip is-active" style={{ cursor: "default" }}>
                  <DownloadIcon size={14} /> Saved offline
                </span>
              ) : downloading ? (
                <span className="ssa-chip" style={{ cursor: "default" }}>
                  Saving… {downloadPercent}%
                </span>
              ) : stream && !stream.external ? (
                <button type="button" className="ssa-btn ssa-btn--ghost ssa-btn--sm" onClick={() => void download()} disabled={!user}>
                  <DownloadIcon size={16} /> Download
                </button>
              ) : null}
            </div>
          </div>

          {stream && !stream.external && duration > 0 ? (
            <p className="ssa-hint">
              Keyboard: <kbd>Space</kbd>/<kbd>K</kbd> play · <kbd>J</kbd>/<kbd>L</kbd> ±10s · <kbd>←</kbd>/<kbd>→</kbd> ±5s ·{" "}
              <kbd>↑</kbd>/<kbd>↓</kbd> volume · <kbd>M</kbd> mute · <kbd>F</kbd> fullscreen · <kbd>C</kbd> subtitles ·{" "}
              <kbd>P</kbd> PiP · <kbd>N</kbd> next · <kbd>0</kbd>–<kbd>9</kbd> jump
            </p>
          ) : null}

          <div className="ssa-watch__below">
            <div className="ssa-panel">
              <div className="ssa-panel__head">
                <h2>Episode {episode.number}</h2>
                <span className="ssa-hint">{formatDuration(episode.durationSec)}</span>
              </div>
              <div className="ssa-panel__body ssa-stack">
                <p style={{ fontSize: 14, color: "#dcdcdc" }}>{episode.synopsis}</p>
                <div className="ssa-watch__nav">
                  <button type="button" className="ssa-btn ssa-btn--secondary ssa-btn--sm" disabled={!prevEpisode} onClick={() => goToEpisode(prevEpisode)}>
                    ← Previous episode
                  </button>
                  <button type="button" className="ssa-btn ssa-btn--primary ssa-btn--sm" disabled={!nextEpisode} onClick={() => goToEpisode(nextEpisode)}>
                    <PlayIcon size={14} /> Next episode
                  </button>
                </div>
              </div>
            </div>
            <div className="ssa-panel ssa-watch__episodes-panel">
              <div className="ssa-panel__head">
                <h3>Episodes</h3>
                <span className="ssa-hint">
                  {currentIndex + 1} / {episodes.length}
                </span>
              </div>
              <div className="ssa-panel__body ssa-panel__body--flush" style={{ maxHeight: 360, overflowY: "auto", padding: 8 }}>
                <nav className="ssa-watch__episodes" aria-label="Episode list">
                  {episodes.map((entry) => (
                    <Link
                      key={entry.id}
                      href={`/watch/${anime.slug}?ep=${entry.id}`}
                      scroll={false}
                      className={`ssa-watch__ep ${entry.id === episode.id ? "is-current" : ""}`}
                      aria-current={entry.id === episode.id ? "true" : undefined}
                    >
                      {entry.thumb ? <img src={entry.thumb} alt="" loading="lazy" /> : <span className="ssa-watch__ep-thumb-fallback">E{entry.number}</span>}
                      <span style={{ minWidth: 0 }}>
                        <span className="ssa-watch__ep-num">
                          S{entry.seasonNumber} · E{entry.number}
                          {entry.isFiller ? " · Filler" : ""}
                        </span>
                        <span className="ssa-watch__ep-title">{entry.title}</span>
                      </span>
                    </Link>
                  ))}
                </nav>
              </div>
            </div>
          </div>
        </div>

        {party && profile ? (
          <PartyPanel
            key={party.code}
            party={party}
            profileId={profile.id}
            hostSync={hostSync}
            onState={(next) => setParty(next)}
            onRemoteSync={(positionSec, isPlaying) => {
              playerRef.current?.syncTo(positionSec, isPlaying);
            }}
            onReaction={handleReaction}
            onLeave={() => setParty(null)}
          />
        ) : null}
      </div>
    </div>
  );
}

export function WatchSkeleton() {
  return (
    <div className="ssa-container ssa-watch" aria-busy="true">
      <Skeleton className="ssa-skeleton--title" />
      <Skeleton style={{ width: "100%", aspectRatio: "16 / 9", marginTop: 12 }} />
    </div>
  );
}
