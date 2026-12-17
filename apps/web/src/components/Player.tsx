"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent
} from "react";
import Hls, { type ErrorData } from "hls.js";
import type { AudioMode, ChapterDTO, MarkerDTO, SubtitleDTO } from "@ssa/shared";
import { usePlayerPrefs } from "@/store/player";
import { formatClock } from "@/lib/format";
import {
  CaptionsIcon,
  ExitFullscreenIcon,
  ForwardIcon,
  FullscreenIcon,
  GearIcon,
  NextIcon,
  PauseIcon,
  PipIcon,
  PlayIcon,
  RewindIcon,
  VolumeIcon
} from "./icons";

export interface PlayerNextEpisode {
  id: number;
  number: number;
  seasonNumber: number;
  title: string;
  thumb: string | null;
}

export interface PlayerHandle {
  seek: (seconds: number) => void;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  getTime: () => number;
  isPaused: () => boolean;
  syncTo: (positionSec: number, isPlaying: boolean) => void;
}

export interface PlayerProps {
  episodeId: number;
  src: string;
  poster?: string | null;
  title: string;
  subtitle?: string;
  autoPlay?: boolean;
  startAt?: number;
  chapters: ChapterDTO[];
  intro: MarkerDTO | null;
  outro: MarkerDTO | null;
  subtitles: SubtitleDTO[];
  audioMode: AudioMode;
  audioModes: AudioMode[];
  onAudioChange?: (mode: AudioMode) => void;
  nextEpisode?: PlayerNextEpisode | null;
  onNext?: () => void;
  onPrev?: () => void;
  hasPrev?: boolean;
  onProgress?: (positionSec: number, durationSec: number, force?: boolean) => void;
  onUserSync?: (positionSec: number, isPlaying: boolean) => void;
  onEnded?: () => void;
}

interface Cue {
  start: number;
  end: number;
  text: string;
}

interface QualityLevel {
  index: number;
  height: number;
  width: number;
  bitrate: number;
}

type MenuKey = "main" | "quality" | "speed" | "captions" | "audio" | "playback";

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const NEXT_WINDOW_SEC = 25;
const SAVE_INTERVAL_MS = 5_000;
const IDLE_MS = 3_000;
const SUB_COLORS = ["#ffffff", "#ffe066", "#7fd1ff", "#9af0c9", "#ffb3c1", "#f47521"];
const QUALITY_CAPS = ["1080p", "720p", "480p", "360p"] as const;

const TIMESTAMP_RE = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{3})/;

function parseTimestamp(text: string): number | null {
  const match = TIMESTAMP_RE.exec(text);
  if (!match) return null;
  const hours = match[1] ? Number(match[1]) : 0;
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const millis = Number(match[4]);
  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

function parseVtt(input: string): Cue[] {
  const cues: Cue[] = [];
  const lines = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!.trim();
    if (line === "" || line.startsWith("WEBVTT") || line.startsWith("NOTE") || line.startsWith("STYLE") || line.startsWith("REGION")) {
      index += 1;
      continue;
    }
    let timingLine = line;
    let textStart = index + 1;
    if (!timingLine.includes("-->")) {
      const next = lines[index + 1]?.trim() ?? "";
      if (next.includes("-->")) {
        timingLine = next;
        textStart = index + 2;
      } else {
        index += 1;
        continue;
      }
    }
    const [rawStart, rawRest] = timingLine.split("-->");
    const start = rawStart ? parseTimestamp(rawStart) : null;
    const end = rawRest ? parseTimestamp(rawRest) : null;
    const textLines: string[] = [];
    let cursor = textStart;
    while (cursor < lines.length && lines[cursor]!.trim() !== "") {
      textLines.push(lines[cursor]!.trim());
      cursor += 1;
    }
    if (start !== null && end !== null && end > start) {
      const text = textLines
        .join("\n")
        .replace(/<[^>]+>/g, "")
        .replace(/\{[^}]+\}/g, "")
        .trim();
      if (text) cues.push({ start, end, text });
    }
    index = cursor + 1;
  }
  return cues;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function levelLabel(level: QualityLevel): string {
  if (level.height > 0) return `${level.height}p`;
  if (level.width > 0) return `${level.width}w`;
  return `${Math.round(level.bitrate / 1000)} kbps`;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

export const Player = forwardRef<PlayerHandle, PlayerProps>(function Player(
  {
    episodeId,
    src,
    poster,
    title,
    subtitle,
    autoPlay = true,
    startAt = 0,
    chapters,
    intro,
    outro,
    subtitles,
    audioMode,
    audioModes,
    onAudioChange,
    nextEpisode = null,
    onNext,
    onPrev,
    hasPrev = false,
    onProgress,
    onUserSync,
    onEnded
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const networkRetriesRef = useRef(0);
  const mediaRecoveriesRef = useRef(0);
  const suppressSyncRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);
  const lastSaveRef = useRef(0);
  const flashTimerRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const cuesRef = useRef<Cue[]>([]);
  const cueTextRef = useRef<string | null>(null);
  const draggedRef = useRef(false);
  const lastTapRef = useRef<{ time: number; x: number } | null>(null);
  const autoSkippedRef = useRef<Set<string>>(new Set());
  const cancelAutoplayRef = useRef(false);
  const advancedRef = useRef(false);
  const startedRef = useRef(false);
  const progressRef = useRef(onProgress);
  const syncRef = useRef(onUserSync);
  const endedRef = useRef(onEnded);
  const nextRef = useRef(onNext);
  const nextEpisodeRef = useRef(nextEpisode);
  const startAtRef = useRef(startAt);
  const autoPlayRef = useRef(autoPlay);
  progressRef.current = onProgress;
  syncRef.current = onUserSync;
  endedRef.current = onEnded;
  nextRef.current = onNext;
  nextEpisodeRef.current = nextEpisode;
  autoPlayRef.current = autoPlay;

  const prefs = usePlayerPrefs();
  const hydrated = usePlayerPrefs((state) => state.hydrated);

  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [needsGesture, setNeedsGesture] = useState(false);
  const [ended, setEnded] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [levels, setLevels] = useState<QualityLevel[]>([]);
  const [selectedLevel, setSelectedLevel] = useState(-1);
  const [speed, setSpeed] = useState(1);
  const [menu, setMenu] = useState<MenuKey | null>(null);
  const [idle, setIdle] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [pip, setPip] = useState(false);
  const [remoteAvailable, setRemoteAvailable] = useState(false);
  const [remoteConnected, setRemoteConnected] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [dismissedNext, setDismissedNext] = useState(false);
  const [dragTime, setDragTime] = useState<number | null>(null);
  const [dragRatio, setDragRatio] = useState<number | null>(null);
  const [hover, setHover] = useState<{ ratio: number; time: number } | null>(null);
  const [activeSubSrc, setActiveSubSrc] = useState<string | null>(null);
  const [activeCue, setActiveCue] = useState<string | null>(null);
  const [skip, setSkip] = useState<{ kind: "intro" | "recap" | "credits"; label: string; start: number; end: number } | null>(null);
  const [canPip, setCanPip] = useState(false);

  const showFlash = useCallback((text: string) => {
    setFlash(text);
    if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setFlash(null), 950);
  }, []);

  const markActive = useCallback(() => {
    setIdle(false);
    if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    idleTimerRef.current = window.setTimeout(() => {
      const video = videoRef.current;
      if (video && !video.paused && !draggedRef.current) setIdle(true);
    }, IDLE_MS);
  }, []);

  const emitSync = useCallback((position: number, isPlaying: boolean) => {
    if (suppressSyncRef.current) return;
    syncRef.current?.(position, isPlaying);
  }, []);

  const emitProgress = useCallback((force: boolean) => {
    const video = videoRef.current;
    if (!video) return;
    const now = Date.now();
    if (!force && now - lastSaveRef.current < SAVE_INTERVAL_MS) return;
    if (!Number.isFinite(video.duration) || video.duration <= 0) return;
    lastSaveRef.current = now;
    progressRef.current?.(video.currentTime, video.duration, force);
  }, []);

  const markers = useMemo(() => {
    const recap: MarkerDTO | null = (() => {
      const chapter = chapters.find((entry) => entry.kind === "recap");
      if (!chapter) return null;
      return { start: chapter.startSec, end: chapter.endSec ?? chapter.startSec + 60 };
    })();
    const introMarker = intro ?? (() => {
      const chapter = chapters.find((entry) => entry.kind === "intro");
      return chapter ? { start: chapter.startSec, end: chapter.endSec ?? chapter.startSec + 90 } : null;
    })();
    const creditsMarker = outro ?? (() => {
      const chapter = chapters.find((entry) => entry.kind === "credits");
      return chapter ? { start: chapter.startSec, end: chapter.endSec ?? chapter.startSec + 90 } : null;
    })();
    return { recap, intro: introMarker, credits: creditsMarker };
  }, [chapters, intro, outro]);
  const markersRef = useRef(markers);
  markersRef.current = markers;

  // ── Subtitle track selection ─────────────────────────────────────────────
  useEffect(() => {
    if (!hydrated) return;
    const pref = prefs.subtitleLang;
    if (pref === "off") {
      setActiveSubSrc(null);
      return;
    }
    if (pref) {
      const match = subtitles.find((track) => track.lang.toLowerCase() === pref.toLowerCase() || track.lang.toLowerCase().startsWith(pref.toLowerCase()));
      if (match) {
        setActiveSubSrc(match.src);
        return;
      }
    }
    const fallback = subtitles.find((track) => track.default) ?? subtitles[0] ?? null;
    setActiveSubSrc(fallback ? fallback.src : null);
    // Only re-run when the track list or the stored preference changes.
  }, [hydrated, prefs.subtitleLang, subtitles]);

  useEffect(() => {
    if (!activeSubSrc) {
      cuesRef.current = [];
      setActiveCue(null);
      cueTextRef.current = null;
      return;
    }
    const controller = new AbortController();
    fetch(activeSubSrc, { signal: controller.signal, credentials: "omit" })
      .then((response) => {
        if (!response.ok) throw new Error(`Subtitle fetch failed (${response.status})`);
        return response.text();
      })
      .then((text) => {
        cuesRef.current = parseVtt(text);
      })
      .catch((cause) => {
        if ((cause as Error).name === "AbortError") return;
        cuesRef.current = [];
      });
    return () => controller.abort();
  }, [activeSubSrc]);

  const activeSubTrack = useMemo(() => subtitles.find((track) => track.src === activeSubSrc) ?? null, [subtitles, activeSubSrc]);

  // ── Video element wiring ─────────────────────────────────────────────────
  const tryPlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const attempt = video.play();
    if (attempt && typeof attempt.catch === "function") {
      attempt
        .then(() => setNeedsGesture(false))
        .catch((cause: unknown) => {
          if ((cause as Error).name === "NotAllowedError") setNeedsGesture(true);
        });
    }
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused || video.ended) {
      if (video.ended) video.currentTime = 0;
      tryPlay();
    } else {
      video.pause();
    }
    markActive();
  }, [markActive, tryPlay]);

  const seekTo = useCallback(
    (seconds: number) => {
      const video = videoRef.current;
      if (!video) return;
      const limit = Number.isFinite(video.duration) && video.duration > 0 ? video.duration - 0.05 : seconds;
      const target = clamp(seconds, 0, Math.max(0, limit));
      if (video.readyState === 0) return;
      video.currentTime = target;
      setCurrentTime(target);
    },
    []
  );

  useImperativeHandle(
    ref,
    () => ({
      seek: (seconds: number) => seekTo(seconds),
      play: () => tryPlay(),
      pause: () => videoRef.current?.pause(),
      toggle: () => togglePlay(),
      getTime: () => videoRef.current?.currentTime ?? 0,
      isPaused: () => videoRef.current?.paused ?? true,
      syncTo: (positionSec: number, isPlaying: boolean) => {
        const video = videoRef.current;
        if (!video) return;
        suppressSyncRef.current = true;
        if (suppressTimerRef.current) window.clearTimeout(suppressTimerRef.current);
        if (Math.abs(video.currentTime - positionSec) > 1.5) seekTo(positionSec);
        if (isPlaying) {
          if (video.paused) tryPlay();
        } else if (!video.paused) {
          video.pause();
        }
        suppressTimerRef.current = window.setTimeout(() => {
          suppressSyncRef.current = false;
        }, 500);
      }
    }),
    [seekTo, togglePlay, tryPlay]
  );

  // HLS / native source setup.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let disposed = false;
    networkRetriesRef.current = 0;
    mediaRecoveriesRef.current = 0;
    startedRef.current = false;
    autoSkippedRef.current = new Set();
    cancelAutoplayRef.current = false;
    advancedRef.current = false;
    setError(null);
    setEnded(false);
    setNeedsGesture(false);
    setBuffering(true);
    setLevels([]);
    setSelectedLevel(-1);
    setCurrentTime(0);
    setDuration(0);
    setBufferedEnd(0);
    setCountdown(null);
    setDismissedNext(false);
    setSkip(null);
    setRemoteAvailable(typeof video.remote !== "undefined");

    const recoverFatal = (data: ErrorData) => {
      if (disposed) return;
      if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
        networkRetriesRef.current += 1;
        if (networkRetriesRef.current <= 3 && hlsRef.current) {
          setBuffering(true);
          const delay = 600 * networkRetriesRef.current;
          retryTimerRef.current = window.setTimeout(() => {
            if (!disposed) hlsRef.current?.startLoad();
          }, delay);
          return;
        }
        setError("The stream dropped and could not be recovered. Check your connection and try again.");
        setBuffering(false);
        return;
      }
      if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
        mediaRecoveriesRef.current += 1;
        if (mediaRecoveriesRef.current <= 2 && hlsRef.current) {
          hlsRef.current.recoverMediaError();
          return;
        }
        setError("This stream could not be decoded. Try another quality or retry the source.");
        setBuffering(false);
        return;
      }
      setError("Playback failed. The source may be offline.");
      setBuffering(false);
    };

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 60,
        maxBufferLength: 30,
        maxMaxBufferLength: 60,
        startFragPrefetch: true,
        startPosition: startAt > 0 ? startAt : -1,
        capLevelToPlayerSize: false
      });
      hlsRef.current = hls;
      hls.attachMedia(video);
      hls.on(Hls.Events.MEDIA_ATTACHED, () => {
        if (!disposed) hls.loadSource(src);
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (disposed) return;
        const nextLevels: QualityLevel[] = hls.levels
          .map((level, index) => ({
            index,
            height: level.height ?? 0,
            width: level.width ?? 0,
            bitrate: level.bitrate ?? 0
          }))
          .sort((a, b) => b.height - a.height || b.bitrate - a.bitrate);
        setLevels(nextLevels);
        networkRetriesRef.current = 0;
        if (autoPlayRef.current && !startedRef.current) {
          startedRef.current = true;
          tryPlay();
        }
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
        if (disposed) return;
        setSelectedLevel(hls.autoLevelEnabled ? -1 : data.level);
      });
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) recoverFatal(data);
      });
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = src;
      video.load();
      if (autoPlayRef.current) {
        startedRef.current = true;
        tryPlay();
      }
    } else {
      setError("This browser cannot play HLS streams. Try a current Chrome, Edge, Firefox or Safari.");
      setBuffering(false);
    }

    return () => {
      disposed = true;
      if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (!Hls.isSupported()) {
        video.removeAttribute("src");
        video.load();
      }
    };
    // Re-initialise only when the source URL changes.
  }, [src, startAt, tryPlay]);

  // Quality preference (manual level, or auto capped by the stored setting).
  useEffect(() => {
    const hls = hlsRef.current;
    if (!hls || levels.length === 0) return;
    let target = selectedLevel;
    if (selectedLevel === -1) {
      const cap = prefs.qualityCap;
      if (cap !== "auto") {
        const maxHeight = Number.parseInt(cap, 10);
        const capped = levels.find((level) => level.height > 0 && level.height <= maxHeight);
        target = capped ? capped.index : levels[levels.length - 1]?.index ?? -1;
      }
    }
    if (hls.currentLevel !== target) hls.currentLevel = target;
  }, [selectedLevel, levels, prefs.qualityCap]);

  // Speed.
  useEffect(() => {
    const video = videoRef.current;
    if (video) video.playbackRate = speed;
  }, [speed]);

  // Volume / mute from persisted prefs.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !hydrated) return;
    video.volume = clamp(prefs.volume, 0, 1);
    video.muted = prefs.muted;
  }, [hydrated, prefs.volume, prefs.muted]);

  // Keep the cue index in sync while playback advances.
  const updateCue = useCallback((time: number) => {
    const list = cuesRef.current;
    let found: string | null = null;
    for (const cue of list) {
      if (time >= cue.start && time <= cue.end) {
        found = cue.text;
        break;
      }
      if (cue.start > time) break;
    }
    if (found !== cueTextRef.current) {
      cueTextRef.current = found;
      setActiveCue(found);
    }
  }, []);

  // Persistent video element listeners.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const handleLoadedMetadata = () => {
      const dur = Number.isFinite(video.duration) ? video.duration : 0;
      setDuration(dur);
      const resumeAt = startAtRef.current;
      if (resumeAt > 5 && dur > 0 && resumeAt < dur - 15) {
        video.currentTime = resumeAt;
        setCurrentTime(resumeAt);
        showFlash(`Resuming from ${formatClock(resumeAt)}`);
      }
    };
    const handleTimeUpdate = () => {
      if (!draggedRef.current) setCurrentTime(video.currentTime);
      updateCue(video.currentTime);
      const dur = Number.isFinite(video.duration) ? video.duration : 0;
      const markersNow = markersRef.current;
      const recap = markersNow.recap;
      const introNow = markersNow.intro;
      const creditsNow = markersNow.credits;

      if (recap && video.currentTime >= recap.start && video.currentTime < recap.end - 1) {
        setSkip({ kind: "recap", label: "Skip recap", start: recap.start, end: recap.end });
      } else if (introNow && video.currentTime >= introNow.start && video.currentTime < introNow.end - 1) {
        setSkip({ kind: "intro", label: "Skip intro", start: introNow.start, end: introNow.end });
      } else if (creditsNow && video.currentTime >= creditsNow.start && video.currentTime < creditsNow.end - 1) {
        setSkip({ kind: "credits", label: "Skip credits", start: creditsNow.start, end: creditsNow.end });
      } else {
        setSkip((current) => (current ? null : current));
      }

      if (usePlayerPrefs.getState().skipIntro) {
        for (const [kind, marker] of [
          ["recap", recap],
          ["intro", introNow]
        ] as const) {
          if (
            marker &&
            video.currentTime >= marker.start &&
            video.currentTime < marker.start + 8 &&
            !autoSkippedRef.current.has(kind)
          ) {
            autoSkippedRef.current.add(kind);
            if (marker.end < dur - 1) {
              video.currentTime = marker.end;
              showFlash(kind === "recap" ? "Recap skipped" : "Intro skipped");
            }
          }
        }
      }

      if (nextEpisodeRef.current && usePlayerPrefs.getState().autoplay && !cancelAutoplayRef.current && dur > 0) {
        const remaining = dur - video.currentTime;
        if (remaining <= NEXT_WINDOW_SEC && remaining > 0.2) {
          setCountdown(Math.max(1, Math.ceil(remaining)));
        } else {
          setCountdown((current) => (current === null ? current : null));
        }
      } else {
        setCountdown((current) => (current === null ? current : null));
      }

      emitProgress(false);
    };
    const handleDurationChange = () => {
      if (Number.isFinite(video.duration)) setDuration(video.duration);
    };
    const handlePlay = () => {
      setPlaying(true);
      setEnded(false);
      markActive();
      emitSync(video.currentTime, true);
    };
    const handlePause = () => {
      setPlaying(false);
      setIdle(false);
      emitProgress(true);
      emitSync(video.currentTime, false);
    };
    const handlePlaying = () => {
      setBuffering(false);
      setNeedsGesture(false);
      networkRetriesRef.current = 0;
      mediaRecoveriesRef.current = 0;
    };
    const handleWaiting = () => {
      if (!video.paused && !video.ended) setBuffering(true);
    };
    const handleCanPlay = () => {
      setBuffering(false);
    };
    const handleProgress = () => {
      if (video.buffered.length > 0) setBufferedEnd(video.buffered.end(video.buffered.length - 1));
    };
    const handleSeeking = () => {
      if (!video.paused) setBuffering(true);
    };
    const handleSeeked = () => {
      setCurrentTime(video.currentTime);
      updateCue(video.currentTime);
      emitProgress(true);
      emitSync(video.currentTime, !video.paused);
    };
    const handleEnded = () => {
      setEnded(true);
      setPlaying(false);
      setCountdown(null);
      setSkip(null);
      setIdle(false);
      emitProgress(true);
      emitSync(video.currentTime, false);
      endedRef.current?.();
      if (!advancedRef.current && nextEpisodeRef.current && usePlayerPrefs.getState().autoplay && !cancelAutoplayRef.current) {
        advancedRef.current = true;
        nextRef.current?.();
      }
    };
    const handleEnterPip = () => setPip(true);
    const handleLeavePip = () => setPip(false);
    const handleRemoteConnect = () => setRemoteConnected(true);
    const handleRemoteConnecting = () => showFlash("Connecting to device…");
    const handleRemoteDisconnect = () => setRemoteConnected(false);
    const handleVolumeChange = () => {
      // Keep persisted prefs in sync when the OS or device changes volume.
    };

    video.addEventListener("loadedmetadata", handleLoadedMetadata);
    video.addEventListener("durationchange", handleDurationChange);
    video.addEventListener("timeupdate", handleTimeUpdate);
    video.addEventListener("play", handlePlay);
    video.addEventListener("pause", handlePause);
    video.addEventListener("playing", handlePlaying);
    video.addEventListener("waiting", handleWaiting);
    video.addEventListener("stalled", handleWaiting);
    video.addEventListener("canplay", handleCanPlay);
    video.addEventListener("progress", handleProgress);
    video.addEventListener("seeking", handleSeeking);
    video.addEventListener("seeked", handleSeeked);
    video.addEventListener("ended", handleEnded);
    video.addEventListener("enterpictureinpicture", handleEnterPip);
    video.addEventListener("leavepictureinpicture", handleLeavePip);
    video.addEventListener("volumechange", handleVolumeChange);
    video.addEventListener("webkitbeginfullscreen", handleEnterPip);
    video.addEventListener("webkitendfullscreen", handleLeavePip);
    const remote = video.remote;
    if (remote) {
      remote.addEventListener("connect", handleRemoteConnect);
      remote.addEventListener("connecting", handleRemoteConnecting);
      remote.addEventListener("disconnect", handleRemoteDisconnect);
    }

    return () => {
      video.removeEventListener("loadedmetadata", handleLoadedMetadata);
      video.removeEventListener("durationchange", handleDurationChange);
      video.removeEventListener("timeupdate", handleTimeUpdate);
      video.removeEventListener("play", handlePlay);
      video.removeEventListener("pause", handlePause);
      video.removeEventListener("playing", handlePlaying);
      video.removeEventListener("waiting", handleWaiting);
      video.removeEventListener("stalled", handleWaiting);
      video.removeEventListener("canplay", handleCanPlay);
      video.removeEventListener("progress", handleProgress);
      video.removeEventListener("seeking", handleSeeking);
      video.removeEventListener("seeked", handleSeeked);
      video.removeEventListener("ended", handleEnded);
      video.removeEventListener("enterpictureinpicture", handleEnterPip);
      video.removeEventListener("leavepictureinpicture", handleLeavePip);
      video.removeEventListener("volumechange", handleVolumeChange);
      if (remote) {
        remote.removeEventListener("connect", handleRemoteConnect);
        remote.removeEventListener("connecting", handleRemoteConnecting);
        remote.removeEventListener("disconnect", handleRemoteDisconnect);
      }
    };
  }, [emitProgress, emitSync, markActive, showFlash, updateCue]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    // document picture-in-picture is Chromium-only; keep the button hidden elsewhere.
    setCanPip(Boolean(document.pictureInPictureEnabled) && !(video as HTMLVideoElement & { disablePictureInPicture?: boolean }).disablePictureInPicture);
    const handleChange = () => {
      setFullscreen(Boolean(document.fullscreenElement && document.fullscreenElement === containerRef.current));
    };
    document.addEventListener("fullscreenchange", handleChange);
    return () => document.removeEventListener("fullscreenchange", handleChange);
  }, []);

  // Flush progress when the tab is hidden or unloaded.
  useEffect(() => {
    const flush = () => emitProgress(true);
    const handleVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [emitProgress]);

  // Screen Wake Lock while playing.
  useEffect(() => {
    let cancelled = false;
    const acquire = async () => {
      try {
        if ("wakeLock" in navigator && document.visibilityState === "visible" && !wakeLockRef.current) {
          const lock = await navigator.wakeLock.request("screen");
          if (cancelled) {
            void lock.release().catch(() => undefined);
            return;
          }
          wakeLockRef.current = lock;
          lock.addEventListener("release", () => {
            if (wakeLockRef.current === lock) wakeLockRef.current = null;
          });
        }
      } catch {
        // Wake Lock is unavailable or denied; playback continues normally.
      }
    };
    const release = () => {
      const lock = wakeLockRef.current;
      wakeLockRef.current = null;
      if (lock) void lock.release().catch(() => undefined);
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && playing && !wakeLockRef.current) void acquire();
    };
    if (playing) void acquire();
    else release();
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibility);
      release();
    };
  }, [playing]);

  // Idle controls.
  useEffect(() => {
    if (!playing || menu) {
      setIdle(false);
      return;
    }
    const timer = window.setTimeout(() => {
      if (!draggedRef.current) setIdle(true);
    }, IDLE_MS);
    idleTimerRef.current = timer;
    return () => window.clearTimeout(timer);
  }, [playing, menu]);

  useEffect(
    () => () => {
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      if (suppressTimerRef.current) window.clearTimeout(suppressTimerRef.current);
    },
    []
  );

  // ── Actions ──────────────────────────────────────────────────────────────
  const toggleFullscreen = useCallback(() => {
    const node = containerRef.current;
    const video = videoRef.current;
    if (!node) return;
    if (document.fullscreenElement === node) {
      void document.exitFullscreen().catch(() => undefined);
    } else if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else if (node.requestFullscreen) {
      void node.requestFullscreen().catch(() => undefined);
    } else if (video && "webkitEnterFullscreen" in video) {
      (video as HTMLVideoElement & { webkitEnterFullscreen: () => void }).webkitEnterFullscreen();
    }
  }, []);

  const togglePip = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement === video) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      showFlash("Picture-in-Picture unavailable");
    }
  }, [showFlash]);

  const promptRemote = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !video.remote) return;
    try {
      await video.remote.prompt();
    } catch {
      // The user dismissed the device picker.
    }
  }, []);

  const retry = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    setError(null);
    setBuffering(true);
    networkRetriesRef.current = 0;
    mediaRecoveriesRef.current = 0;
    if (hlsRef.current) {
      hlsRef.current.loadSource(src);
      hlsRef.current.startLoad();
      tryPlay();
    } else {
      video.load();
      tryPlay();
    }
  }, [src, tryPlay]);

  const seekBy = useCallback(
    (delta: number) => {
      const video = videoRef.current;
      if (!video) return;
      const next = clamp(video.currentTime + delta, 0, Math.max(0, (video.duration || 0) - 0.1));
      seekTo(next);
      showFlash(`${delta > 0 ? "+" : ""}${Math.round(delta)}s`);
    },
    [seekTo, showFlash]
  );

  const changeVolume = useCallback(
    (value: number) => {
      const next = clamp(value, 0, 1);
      prefs.patch({ volume: next, muted: next === 0 ? true : false });
      showFlash(`Volume ${Math.round(next * 100)}%`);
    },
    [prefs, showFlash]
  );

  const toggleMute = useCallback(() => {
    const nextMuted = !prefs.muted;
    prefs.patch(nextMuted ? { muted: true } : { muted: false, volume: prefs.volume === 0 ? 0.6 : prefs.volume });
    showFlash(nextMuted ? "Muted" : "Unmuted");
  }, [prefs, showFlash]);

  const handleSkip = useCallback(() => {
    const video = videoRef.current;
    if (!video || !skip) return;
    const dur = video.duration || duration;
    if (skip.kind === "credits") {
      if (nextEpisode) {
        nextRef.current?.();
      } else {
        seekTo(Math.max(0, dur - 0.1));
      }
    } else {
      seekTo(Math.min(skip.end, Math.max(0, dur - 1)));
      showFlash(skip.kind === "recap" ? "Recap skipped" : "Intro skipped");
    }
    setSkip(null);
  }, [duration, nextEpisode, seekTo, showFlash, skip]);

  const selectSubtitle = useCallback(
    (track: SubtitleDTO | null) => {
      setActiveSubSrc(track ? track.src : null);
      prefs.set("subtitleLang", track ? track.lang : "off");
    },
    [prefs]
  );

  const cycleSubtitle = useCallback(() => {
    const order: (SubtitleDTO | null)[] = [null, ...subtitles];
    const index = order.findIndex((entry) => (entry ? entry.src === activeSubSrc : activeSubSrc === null));
    const next = order[(index + 1) % order.length] ?? null;
    selectSubtitle(next);
    showFlash(next ? `Subtitles: ${next.label}` : "Subtitles off");
  }, [activeSubSrc, selectSubtitle, showFlash, subtitles]);

  const handleNext = useCallback(() => {
    if (!nextEpisode) return;
    advancedRef.current = true;
    nextRef.current?.();
  }, [nextEpisode]);

  const progressRatio = (() => {
    const ref = draggedRef.current && dragTime !== null ? dragTime : currentTime;
    if (duration <= 0) return 0;
    return clamp(ref / duration, 0, 1);
  })();
  const displayTime = draggedRef.current && dragTime !== null ? dragTime : currentTime;
  const displayedRatio = draggingRatio(dragRatio, progressRatio);

  const pointerRatio = (event: ReactPointerEvent<HTMLDivElement>): number => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return clamp((event.clientX - rect.left) / rect.width, 0, 1);
  };

  const onProgressPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    draggedRef.current = true;
    const ratio = pointerRatio(event);
    setDragTime(ratio * duration);
    setDragRatio(ratio);
    markActive();
  };
  const onProgressPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    const ratio = pointerRatio(event);
    if (draggedRef.current) {
      setDragTime(ratio * duration);
      setDragRatio(ratio);
    }
    setHover({ ratio, time: ratio * duration });
  };
  const onProgressPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggedRef.current) return;
    const ratio = pointerRatio(event);
    draggedRef.current = false;
    const target = ratio * duration;
    setDragTime(null);
    setDragRatio(null);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer capture was already released.
    }
    seekTo(target);
    emitProgress(true);
  };
  const onProgressPointerCancel = () => {
    draggedRef.current = false;
    setDragTime(null);
    setDragRatio(null);
  };
  const onProgressKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (duration <= 0) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
      const delta = event.key === "ArrowRight" ? 5 : -5;
      seekTo(currentTime + delta);
    } else if (event.key === "Home") {
      event.preventDefault();
      event.stopPropagation();
      seekTo(0);
    } else if (event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      seekTo(duration - 0.1);
    }
  };

  const onPlayerKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (isTypingTarget(event.target)) return;
    const key = event.key;
    const lower = key.toLowerCase();
    markActive();
    if (key === " " || lower === "k") {
      event.preventDefault();
      togglePlay();
    } else if (key === "ArrowLeft") {
      event.preventDefault();
      seekBy(-5);
    } else if (key === "ArrowRight") {
      event.preventDefault();
      seekBy(5);
    } else if (lower === "j") {
      event.preventDefault();
      seekBy(-10);
    } else if (lower === "l") {
      event.preventDefault();
      seekBy(10);
    } else if (key === "ArrowUp") {
      event.preventDefault();
      changeVolume(prefs.volume + 0.05);
    } else if (key === "ArrowDown") {
      event.preventDefault();
      changeVolume(prefs.volume - 0.05);
    } else if (lower === "m") {
      event.preventDefault();
      toggleMute();
    } else if (lower === "f") {
      event.preventDefault();
      toggleFullscreen();
    } else if (lower === "c") {
      event.preventDefault();
      cycleSubtitle();
    } else if (lower === "p") {
      event.preventDefault();
      void togglePip();
    } else if (lower === "n" && nextEpisode) {
      event.preventDefault();
      handleNext();
    } else if (key === "Escape") {
      if (menu) setMenu(null);
      else if (fullscreen) toggleFullscreen();
    } else if (key >= "0" && key <= "9") {
      event.preventDefault();
      const percent = Number(key) * 10;
      seekTo((duration * percent) / 100);
    }
  };

  const onVideoTouchEnd = (event: React.TouchEvent<HTMLVideoElement>) => {
    const touch = event.changedTouches[0];
    if (!touch) return;
    const now = Date.now();
    const previous = lastTapRef.current;
    if (previous && now - previous.time < 300) {
      const rect = event.currentTarget.getBoundingClientRect();
      const relativeX = (touch.clientX - rect.left) / Math.max(1, rect.width);
      if (relativeX < 0.4) {
        seekBy(-10);
        lastTapRef.current = null;
        return;
      }
      if (relativeX > 0.6) {
        seekBy(10);
        lastTapRef.current = null;
        return;
      }
    }
    lastTapRef.current = { time: now, x: touch.clientX };
  };

  const subtitleStyle: CSSProperties = {
    color: prefs.subtitleColor,
    backgroundColor: prefs.subtitleBackground > 0 ? `rgba(0, 0, 0, ${clamp(prefs.subtitleBackground, 0, 0.95)})` : "transparent",
    fontSize: prefs.subtitleSize === "S" ? "clamp(14px, 2.1vw, 19px)" : prefs.subtitleSize === "L" ? "clamp(21px, 3.3vw, 32px)" : "clamp(17px, 2.7vw, 25px)",
    textShadow:
      prefs.subtitleEdge === "outline"
        ? "2px 0 0 #000, -2px 0 0 #000, 0 2px 0 #000, 0 -2px 0 #000, 1px 1px 0 #000, -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000"
        : prefs.subtitleEdge === "shadow"
          ? "0 2px 6px rgba(0, 0, 0, 0.9)"
          : "none"
  };

  const qualityLabelText = selectedLevel === -1 ? (prefs.qualityCap === "auto" ? "Auto" : `Auto (${prefs.qualityCap})`) : levelLabel(levels.find((level) => level.index === selectedLevel) ?? { index: selectedLevel, height: 0, width: 0, bitrate: 0 });
  const subtitleLabelText = activeSubTrack ? activeSubTrack.label : "Off";
  const menuOpen = menu !== null;
  const skipVisible = skip !== null && !ended && !menuOpen;
  const nextCardVisible = Boolean(nextEpisode && countdown !== null && !dismissedNext && !ended && !menuOpen);
  const hasPrevButton = hasPrev && Boolean(onPrev);

  return (
    <div
      ref={containerRef}
      className={`ssa-player ${idle && !menuOpen ? "is-idle" : ""} ${menuOpen ? "is-menu-open" : ""}`}
      tabIndex={0}
      role="region"
      aria-label={`Video player: ${title}`}
      onKeyDown={onPlayerKeyDown}
      onPointerMove={markActive}
      onPointerDown={markActive}
      onMouseLeave={() => {
        if (playing && !menuOpen) setIdle(true);
      }}
    >
      <video
        ref={videoRef}
        poster={poster ?? undefined}
        playsInline
        preload="metadata"
        tabIndex={-1}
        onClick={() => {
          markActive();
          if (needsGesture) tryPlay();
          else togglePlay();
        }}
        onDoubleClick={() => toggleFullscreen()}
        onTouchEnd={onVideoTouchEnd}
      />

      {/* Subtitles */}
      <div className="ssa-player__subtitle" aria-live="off" style={{ bottom: idle && !menuOpen ? "6%" : undefined }}>
        {activeCue ? (
          <span data-subtitle-size={prefs.subtitleSize} style={subtitleStyle}>
            {activeCue}
          </span>
        ) : null}
      </div>

      {/* Top bar */}
      <div className="ssa-player__top">
        <div style={{ minWidth: 0 }}>
          <div className="ssa-player__top-title">{title}</div>
          <div className="ssa-player__top-sub">
            {subtitle ? `${subtitle} · ` : ""}
            {audioMode === "DUB" ? "English Dub" : "Original audio"}
          </div>
        </div>
        <div className="ssa-player__top-actions">
          {remoteAvailable ? (
            <button
              type="button"
              className={`ssa-player__btn ${remoteConnected ? "is-on" : ""}`}
              aria-label={remoteConnected ? "Disconnect cast device" : "Cast to device"}
              aria-pressed={remoteConnected}
              onClick={() => void promptRemote()}
            >
              <CastIcon />
            </button>
          ) : null}
          {canPip ? (
            <button
              type="button"
              className={`ssa-player__btn ${pip ? "is-on" : ""}`}
              aria-label={pip ? "Exit Picture-in-Picture" : "Picture-in-Picture"}
              aria-pressed={pip}
              onClick={() => void togglePip()}
            >
              <PipIcon size={20} />
            </button>
          ) : null}
        </div>
      </div>

      {/* Center state */}
      {buffering && !error ? (
        <div className="ssa-player__center" aria-live="polite" aria-label="Buffering">
          <div className="ssa-player__spinner" />
        </div>
      ) : needsGesture && !error ? (
        <div className="ssa-player__center">
          <button type="button" onClick={() => tryPlay()} aria-label="Play video">
            <PlayIcon size={36} />
          </button>
        </div>
      ) : !playing && !ended && !error && !menuOpen ? (
        <div className="ssa-player__center">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              togglePlay();
            }}
            aria-label="Play video"
          >
            <PlayIcon size={36} />
          </button>
        </div>
      ) : null}

      {/* Skip intro / recap / credits */}
      {skipVisible && skip ? (
        <button type="button" className="ssa-player__skip" onClick={handleSkip}>
          {skip.label}
          <NextIcon size={16} />
        </button>
      ) : null}

      {/* Up-next countdown card */}
      {nextCardVisible && nextEpisode && countdown !== null ? (
        <div className="ssa-player__next" role="status" aria-live="polite">
          {nextEpisode.thumb ? <img src={nextEpisode.thumb} alt="" /> : <span aria-hidden="true" />}
          <div className="ssa-player__next-copy">
            <small>Up next in {countdown}s</small>
            <strong>
              S{nextEpisode.seasonNumber} E{nextEpisode.number} · {nextEpisode.title}
            </strong>
            <div className="ssa-player__next-actions">
              <button type="button" onClick={handleNext}>
                Play now
              </button>
              <button
                type="button"
                onClick={() => {
                  cancelAutoplayRef.current = true;
                  setDismissedNext(true);
                  setCountdown(null);
                }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {flash && !ended ? (
        <div className="ssa-player__toast" role="status" aria-live="polite">
          {flash}
        </div>
      ) : null}

      {/* Bottom gradient + controls */}
      <div className="ssa-player__gradient" aria-hidden="true" />
      <div className="ssa-player__controls">
        <div className="ssa-player__progress-row">
          <div
            className={`ssa-player__progress ${draggedRef.current ? "is-dragging" : ""}`}
            role="slider"
            tabIndex={0}
            aria-label="Seek"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(displayTime)}
            aria-valuetext={`${formatClock(displayTime)} of ${formatClock(duration)}`}
            onPointerDown={onProgressPointerDown}
            onPointerMove={onProgressPointerMove}
            onPointerUp={onProgressPointerUp}
            onPointerCancel={onProgressPointerCancel}
            onPointerLeave={() => setHover(null)}
            onKeyDown={onProgressKeyDown}
          >
            <div className="ssa-player__track">
              {markers.recap ? (
                <span
                  className="ssa-player__marker ssa-player__marker--recap"
                  style={{ left: `${ratioPercent(markers.recap.start, duration)}%` }}
                  title="Recap"
                />
              ) : null}
              {markers.intro ? (
                <span
                  className="ssa-player__marker ssa-player__marker--intro"
                  style={{ left: `${ratioPercent(markers.intro.start, duration)}%` }}
                  title="Intro"
                />
              ) : null}
              {markers.credits ? (
                <span
                  className="ssa-player__marker ssa-player__marker--credits"
                  style={{ left: `${ratioPercent(markers.credits.start, duration)}%` }}
                  title="Credits"
                />
              ) : null}
              <span className="ssa-player__buffered" style={{ width: `${ratioPercent(bufferedEnd, duration)}%` }} />
              <span className="ssa-player__played" style={{ width: `${displayedRatio * 100}%` }} />
              <span className="ssa-player__knob" style={{ left: `${displayedRatio * 100}%` }} />
            </div>
            {hover && duration > 0 && !draggedRef.current ? (
              <span className="ssa-player__hover-time" style={{ left: `${hover.ratio * 100}%` }}>
                {formatClock(hover.time)}
              </span>
            ) : null}
          </div>
          <span className="ssa-player__time">
            {formatClock(displayTime)} / {formatClock(duration)}
          </span>
        </div>

        <div className="ssa-player__buttons">
          <div className="ssa-player__group">
            <button type="button" className="ssa-player__btn" aria-label={playing ? "Pause" : "Play"} onClick={togglePlay}>
              {playing ? <PauseIcon size={24} /> : <PlayIcon size={24} />}
            </button>
            <button type="button" className="ssa-player__btn" aria-label="Rewind 10 seconds" onClick={() => seekBy(-10)}>
              <RewindIcon size={20} />
            </button>
            <button type="button" className="ssa-player__btn" aria-label="Forward 10 seconds" onClick={() => seekBy(10)}>
              <ForwardIcon size={20} />
            </button>
            <div className="ssa-player__volume">
              <button
                type="button"
                className="ssa-player__btn"
                aria-label={prefs.muted || prefs.volume === 0 ? "Unmute" : "Mute"}
                aria-pressed={prefs.muted}
                onClick={toggleMute}
              >
                <VolumeIcon size={22} muted={prefs.muted || prefs.volume === 0} />
              </button>
              <div className="ssa-player__volume-slider">
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={prefs.muted ? 0 : prefs.volume}
                  aria-label="Volume"
                  onChange={(event) => changeVolume(Number(event.target.value))}
                />
              </div>
            </div>
            {hasPrevButton ? (
              <button type="button" className="ssa-player__btn" aria-label="Previous episode" onClick={onPrev}>
                <PrevEpisodeIcon />
              </button>
            ) : null}
            {nextEpisode ? (
              <button type="button" className="ssa-player__btn" aria-label="Next episode" onClick={handleNext}>
                <NextIcon size={20} />
              </button>
            ) : null}
          </div>

          <div className="ssa-player__group">
            <button
              type="button"
              className={`ssa-player__btn ${activeCue ? "is-on" : ""}`}
              aria-label={activeSubTrack ? `Subtitles: ${activeSubTrack.label}. Click to cycle.` : "Subtitles off. Click to enable."}
              onClick={cycleSubtitle}
            >
              <CaptionsIcon size={22} />
            </button>
            <button
              type="button"
              className={`ssa-player__btn ${menuOpen ? "is-on" : ""}`}
              aria-label="Settings"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenu((current) => (current ? null : "main"))}
            >
              <GearIcon size={22} />
            </button>
            <button
              type="button"
              className="ssa-player__btn"
              aria-label={fullscreen ? "Exit fullscreen" : "Fullscreen"}
              aria-pressed={fullscreen}
              onClick={toggleFullscreen}
            >
              {fullscreen ? <ExitFullscreenIcon size={22} /> : <FullscreenIcon size={22} />}
            </button>
          </div>
        </div>
      </div>

      {/* Settings menu */}
      {menu ? (
        <div className="ssa-player__menu" role="menu" aria-label="Player settings" onClick={(event) => event.stopPropagation()}>
          {menu === "main" ? (
            <>
              <h4>Playback</h4>
              <button type="button" role="menuitem" className="ssa-player__menu-item" onClick={() => setMenu("quality")}>
                <span>Quality</span>
                <small>{qualityLabelText} ›</small>
              </button>
              <button type="button" role="menuitem" className="ssa-player__menu-item" onClick={() => setMenu("speed")}>
                <span>Speed</span>
                <small>{speed === 1 ? "Normal" : `${speed}×`} ›</small>
              </button>
              <button type="button" role="menuitem" className="ssa-player__menu-item" onClick={() => setMenu("captions")}>
                <span>Subtitles</span>
                <small>{subtitleLabelText} ›</small>
              </button>
              {audioModes.length > 1 ? (
                <button type="button" role="menuitem" className="ssa-player__menu-item" onClick={() => setMenu("audio")}>
                  <span>Audio</span>
                  <small>{audioMode === "DUB" ? "English Dub" : "Original + Subs"} ›</small>
                </button>
              ) : null}
              <button type="button" role="menuitem" className="ssa-player__menu-item" onClick={() => setMenu("playback")}>
                <span>Playback settings</span>
                <small>›</small>
              </button>
              <h4>View</h4>
              <button type="button" role="menuitem" className="ssa-player__menu-item" onClick={cycleSubtitle}>
                <span>Toggle subtitles</span>
                <small>{subtitleLabelText}</small>
              </button>
              {canPip ? (
                <button
                  type="button"
                  role="menuitem"
                  className="ssa-player__menu-item"
                  onClick={() => {
                    setMenu(null);
                    void togglePip();
                  }}
                >
                  <span>Picture-in-Picture</span>
                  <small>{pip ? "On" : "Off"}</small>
                </button>
              ) : null}
              {remoteAvailable ? (
                <button
                  type="button"
                  role="menuitem"
                  className="ssa-player__menu-item"
                  onClick={() => {
                    setMenu(null);
                    void promptRemote();
                  }}
                >
                  <span>Cast to device</span>
                  <small>{remoteConnected ? "Connected" : "Off"}</small>
                </button>
              ) : null}
            </>
          ) : null}

          {menu === "quality" ? (
            <>
              <h4>Quality</h4>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={selectedLevel === -1}
                className={`ssa-player__menu-item ${selectedLevel === -1 ? "is-active" : ""}`}
                onClick={() => {
                  setSelectedLevel(-1);
                }}
              >
                <span>Auto</span>
                <small>{prefs.qualityCap === "auto" ? "Adaptive" : `Cap ${prefs.qualityCap}`}</small>
              </button>
              {levels.length === 0 ? (
                <div className="ssa-player__menu-row" style={{ color: "#9a9a9a" }}>
                  Detecting qualities…
                </div>
              ) : (
                levels.map((level) => (
                  <button
                    key={level.index}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selectedLevel === level.index}
                    className={`ssa-player__menu-item ${selectedLevel === level.index ? "is-active" : ""}`}
                    onClick={() => setSelectedLevel(level.index)}
                  >
                    <span>{levelLabel(level)}</span>
                    <small>{Math.round(level.bitrate / 1000)} kbps</small>
                  </button>
                ))
              )}
              <h4>Data saver cap</h4>
              <div className="ssa-player__swatches" style={{ flexWrap: "wrap" }}>
                {(["auto", ...QUALITY_CAPS] as const).map((cap) => (
                  <button
                    key={cap}
                    type="button"
                    className={`ssa-chip ${prefs.qualityCap === cap ? "is-active" : ""}`}
                    style={{ padding: "4px 10px", fontSize: 12 }}
                    aria-pressed={prefs.qualityCap === cap}
                    onClick={() => prefs.set("qualityCap", cap)}
                  >
                    {cap === "auto" ? "Auto" : cap}
                  </button>
                ))}
              </div>
              <div className="ssa-player__menu-row">
                <button type="button" className="ssa-btn ssa-btn--ghost ssa-btn--sm" onClick={() => setMenu("main")}>
                  ← Back
                </button>
              </div>
            </>
          ) : null}

          {menu === "speed" ? (
            <>
              <h4>Playback speed</h4>
              {SPEEDS.map((entry) => (
                <button
                  key={entry}
                  type="button"
                  role="menuitemradio"
                  aria-checked={speed === entry}
                  className={`ssa-player__menu-item ${speed === entry ? "is-active" : ""}`}
                  onClick={() => {
                    setSpeed(entry);
                    setMenu("main");
                    showFlash(`Speed ${entry}×`);
                  }}
                >
                  <span>{entry === 1 ? "Normal" : `${entry}×`}</span>
                  {speed === entry ? <small>✓</small> : null}
                </button>
              ))}
              <div className="ssa-player__menu-row">
                <button type="button" className="ssa-btn ssa-btn--ghost ssa-btn--sm" onClick={() => setMenu("main")}>
                  ← Back
                </button>
              </div>
            </>
          ) : null}

          {menu === "captions" ? (
            <>
              <h4>Subtitles</h4>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={activeSubSrc === null}
                className={`ssa-player__menu-item ${activeSubSrc === null ? "is-active" : ""}`}
                onClick={() => selectSubtitle(null)}
              >
                <span>Off</span>
                {activeSubSrc === null ? <small>✓</small> : null}
              </button>
              {subtitles.length === 0 ? (
                <div className="ssa-player__menu-row" style={{ color: "#9a9a9a" }}>
                  No subtitle tracks for this episode.
                </div>
              ) : (
                subtitles.map((track) => (
                  <button
                    key={`${track.lang}-${track.src}`}
                    type="button"
                    role="menuitemradio"
                    aria-checked={activeSubSrc === track.src}
                    className={`ssa-player__menu-item ${activeSubSrc === track.src ? "is-active" : ""}`}
                    onClick={() => selectSubtitle(track)}
                  >
                    <span>{track.label}</span>
                    <small>{activeSubSrc === track.src ? "✓" : track.lang.toUpperCase()}</small>
                  </button>
                ))
              )}

              <h4>Caption style</h4>
              <div className="ssa-player__menu-row">
                <span>Size</span>
                <div className="ssa-inline" style={{ gap: 4 }}>
                  {(["S", "M", "L"] as const).map((size) => (
                    <button
                      key={size}
                      type="button"
                      className={`ssa-filter-chip ${prefs.subtitleSize === size ? "is-active" : ""}`}
                      aria-pressed={prefs.subtitleSize === size}
                      onClick={() => prefs.set("subtitleSize", size)}
                    >
                      {size}
                    </button>
                  ))}
                </div>
              </div>
              <div className="ssa-player__menu-row">
                <span>Edge</span>
                <div className="ssa-inline" style={{ gap: 4 }}>
                  {(["none", "outline", "shadow"] as const).map((edge) => (
                    <button
                      key={edge}
                      type="button"
                      className={`ssa-filter-chip ${prefs.subtitleEdge === edge ? "is-active" : ""}`}
                      aria-pressed={prefs.subtitleEdge === edge}
                      onClick={() => prefs.set("subtitleEdge", edge)}
                    >
                      {edge === "none" ? "None" : edge === "outline" ? "Outline" : "Shadow"}
                    </button>
                  ))}
                </div>
              </div>
              <div className="ssa-player__swatches" aria-label="Caption color">
                {SUB_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    className={`ssa-player__swatch ${prefs.subtitleColor.toLowerCase() === color ? "is-active" : ""}`}
                    style={{ background: color }}
                    aria-label={`Caption colour ${color}`}
                    aria-pressed={prefs.subtitleColor.toLowerCase() === color}
                    onClick={() => prefs.set("subtitleColor", color)}
                  />
                ))}
              </div>
              <div className="ssa-player__menu-row">
                <span>Background</span>
                <input
                  type="range"
                  min={0}
                  max={0.9}
                  step={0.05}
                  value={prefs.subtitleBackground}
                  aria-label="Caption background opacity"
                  onChange={(event) => prefs.set("subtitleBackground", Number(event.target.value))}
                />
              </div>
              <div className="ssa-player__preview" style={subtitleStyle}>
                {activeCue ?? "Subtitles preview"}
              </div>
              <div className="ssa-player__menu-row">
                <button type="button" className="ssa-btn ssa-btn--ghost ssa-btn--sm" onClick={() => setMenu("main")}>
                  ← Back
                </button>
              </div>
            </>
          ) : null}

          {menu === "audio" ? (
            <>
              <h4>Audio</h4>
              {audioModes.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  role="menuitemradio"
                  aria-checked={audioMode === mode}
                  className={`ssa-player__menu-item ${audioMode === mode ? "is-active" : ""}`}
                  onClick={() => {
                    setMenu(null);
                    if (mode !== audioMode) onAudioChange?.(mode);
                  }}
                >
                  <span>{mode === "DUB" ? "English Dub" : "Original Japanese + Subtitles"}</span>
                  <small>{mode === audioMode ? "✓" : mode}</small>
                </button>
              ))}
              <div className="ssa-player__menu-row">
                <button type="button" className="ssa-btn ssa-btn--ghost ssa-btn--sm" onClick={() => setMenu("main")}>
                  ← Back
                </button>
              </div>
            </>
          ) : null}

          {menu === "playback" ? (
            <>
              <h4>Playback settings</h4>
              <div className="ssa-player__menu-row">
                <span>Autoplay next episode</span>
                <label className="ssa-switch">
                  <input
                    type="checkbox"
                    checked={prefs.autoplay}
                    aria-label="Autoplay next episode"
                    onChange={(event) => {
                      prefs.set("autoplay", event.target.checked);
                      if (event.target.checked) {
                        cancelAutoplayRef.current = false;
                        setDismissedNext(false);
                      }
                    }}
                  />
                  <span />
                </label>
              </div>
              <div className="ssa-player__menu-row">
                <span>Skip intro &amp; recap automatically</span>
                <label className="ssa-switch">
                  <input
                    type="checkbox"
                    checked={prefs.skipIntro}
                    aria-label="Skip intro and recap automatically"
                    onChange={(event) => prefs.set("skipIntro", event.target.checked)}
                  />
                  <span />
                </label>
              </div>
              <div className="ssa-player__menu-row">
                <span>Start muted</span>
                <label className="ssa-switch">
                  <input
                    type="checkbox"
                    checked={prefs.muted}
                    aria-label="Start muted"
                    onChange={(event) => prefs.set("muted", event.target.checked)}
                  />
                  <span />
                </label>
              </div>
              <div className="ssa-player__menu-row">
                <button type="button" className="ssa-btn ssa-btn--ghost ssa-btn--sm" onClick={() => setMenu("main")}>
                  ← Back
                </button>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {/* Ended overlay */}
      {ended && !error ? (
        <div className="ssa-player__auto-next" role="dialog" aria-label="Episode finished">
          <div className="ssa-player__auto-next-card">
            {nextEpisode?.thumb ? <img src={nextEpisode.thumb} alt="" /> : null}
            <h3 style={{ fontSize: 20 }}>{nextEpisode ? "Up next" : "Episode finished"}</h3>
            {nextEpisode ? (
              <p style={{ color: "#cfcfcf", fontSize: 14 }}>
                S{nextEpisode.seasonNumber} E{nextEpisode.number} · {nextEpisode.title}
              </p>
            ) : (
              <p style={{ color: "#cfcfcf", fontSize: 14 }}>You have reached the end of this batch.</p>
            )}
            <div className="ssa-inline" style={{ justifyContent: "center" }}>
              <button
                type="button"
                className="ssa-btn ssa-btn--secondary"
                onClick={() => {
                  setEnded(false);
                  seekTo(0);
                  tryPlay();
                }}
              >
                Replay
              </button>
              {nextEpisode ? (
                <button type="button" className="ssa-btn ssa-btn--primary" onClick={handleNext}>
                  Play next episode
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Error overlay */}
      {error ? (
        <div className="ssa-player__error" role="alert">
          <div className="ssa-player__error-card">
            <h3>Playback error</h3>
            <p>{error}</p>
            <div className="ssa-inline" style={{ justifyContent: "center" }}>
              <button type="button" className="ssa-btn ssa-btn--primary" onClick={retry}>
                Retry
              </button>
              {levels.length > 0 ? (
                <button
                  type="button"
                  className="ssa-btn ssa-btn--secondary"
                  onClick={() => {
                    setSelectedLevel(levels[levels.length - 1]?.index ?? -1);
                    retry();
                  }}
                >
                  Use lowest quality
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <span className="ssa-sr-only" aria-live="polite">
        {playing ? "Playing" : "Paused"} · {formatClock(currentTime)} of {formatClock(duration)}
      </span>
      <span className="ssa-sr-only" data-episode={episodeId} />
    </div>
  );
});

function ratioPercent(value: number, duration: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(duration) || duration <= 0) return 0;
  return clamp((value / duration) * 100, 0, 100);
}

function draggingRatio(dragRatio: number | null, fallback: number): number {
  return dragRatio !== null ? dragRatio : fallback;
}

function CastIcon() {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 16.1A5 5 0 0 1 5.9 20M2 12.05A9 9 0 0 1 9.95 20M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6" />
      <path d="M2 20h.01" />
    </svg>
  );
}

function PrevEpisodeIcon() {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M7 5h2v14H7zM19 5v14l-9-7z" />
    </svg>
  );
}
