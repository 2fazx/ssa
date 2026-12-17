export const COMPLETE_THRESHOLD = 0.92;
export const MIN_RESUME_SECONDS = 5;

export interface ProgressSnapshot {
  positionSec: number;
  durationSec: number;
  completed: boolean;
}

/** Clamp a position to a sane range; a zero duration cannot complete an episode. */
export function sanitizePosition(positionSec: number, durationSec: number): number {
  if (!Number.isFinite(positionSec) || positionSec < 0) return 0;
  if (!Number.isFinite(durationSec) || durationSec <= 0) return Math.floor(positionSec);
  return Math.min(Math.floor(positionSec), Math.floor(durationSec));
}

/** Mark complete at 92% of runtime (§7). Explicit completion from the server wins. */
export function computeProgress(positionSec: number, durationSec: number): ProgressSnapshot {
  const safeDuration = Number.isFinite(durationSec) && durationSec > 0 ? Math.round(durationSec) : 0;
  const safePosition = sanitizePosition(positionSec, safeDuration);
  const ratio = safeDuration > 0 ? safePosition / safeDuration : 0;
  return {
    positionSec: safePosition,
    durationSec: safeDuration,
    completed: safeDuration > 0 && ratio >= COMPLETE_THRESHOLD
  };
}

/** Where playback should start for a saved progress row. */
export function resumePosition(positionSec: number, durationSec: number, completed: boolean): number {
  if (completed) return 0;
  const position = sanitizePosition(positionSec, durationSec);
  if (position <= MIN_RESUME_SECONDS) return 0;
  if (durationSec > 0 && position >= durationSec * COMPLETE_THRESHOLD) return 0;
  return position;
}

/** Whole seconds remaining, floored at zero. */
export function timeLeft(positionSec: number, durationSec: number): number {
  return Math.max(0, Math.floor(durationSec) - Math.floor(positionSec));
}

/** Pick the next episode id in a flat ordered list; wraps nothing. */
export function pickAdjacentEpisode<T extends { id: number }>(episodes: T[], currentId: number, delta: 1 | -1): T | null {
  const index = episodes.findIndex((episode) => episode.id === currentId);
  if (index === -1) return null;
  return episodes[index + delta] ?? null;
}

/** 1-based percent for progress bars, 0..100. */
export function progressPercent(positionSec: number, durationSec: number): number {
  if (!Number.isFinite(positionSec) || !Number.isFinite(durationSec) || durationSec <= 0) return 0;
  return Math.max(0, Math.min(100, (positionSec / durationSec) * 100));
}

/** Seconds since an ISO timestamp, floored at zero. */
export function secondsSince(iso: string, now: number = Date.now()): number {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return 0;
  return Math.max(0, (now - then) / 1000);
}
