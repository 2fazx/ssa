import type { AiringStatus, SeasonName } from "@ssa/shared";

export function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return "0:00";
  const seconds = Math.floor(totalSeconds % 60);
  const minutes = Math.floor((totalSeconds / 60) % 60);
  const hours = Math.floor(totalSeconds / 3600);
  const mm = hours > 0 ? String(minutes).padStart(2, "0") : String(minutes);
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatRuntime(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return "—";
  const minutes = Math.round(totalSeconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function timeAgo(iso: string, now = Date.now()): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return "";
  const diff = Math.max(0, now - then) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86_400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 604_800) return `${Math.floor(diff / 86_400)}d ago`;
  return new Date(then).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function formatClock(seconds: number): string {
  const value = Math.max(0, Math.floor(seconds));
  const m = Math.floor(value / 60);
  const s = value % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function seasonLabel(season: SeasonName, year: number): string {
  const name = season.charAt(0) + season.slice(1).toLowerCase();
  return `${name} ${year}`;
}

export function statusLabel(status: AiringStatus): string {
  if (status === "AIRING") return "Airing";
  if (status === "UPCOMING") return "Upcoming";
  return "Finished";
}

export function countdown(targetIso: string, now = Date.now()): string {
  const target = Date.parse(targetIso);
  if (!Number.isFinite(target)) return "";
  let diff = Math.max(0, Math.floor((target - now) / 1000));
  const days = Math.floor(diff / 86_400);
  diff -= days * 86_400;
  const hours = Math.floor(diff / 3600);
  diff -= hours * 3600;
  const minutes = Math.floor(diff / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export function formatAirDate(iso: string): { day: string; time: string; weekday: string } {
  const date = new Date(iso);
  return {
    day: date.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
    time: date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }),
    weekday: date.toLocaleDateString(undefined, { weekday: "long" })
  };
}

export function nextEpisodeNumber(episodes: { id: number; number: number }[], currentId: number): number | null {
  const index = episodes.findIndex((episode) => episode.id === currentId);
  if (index === -1 || index + 1 >= episodes.length) return null;
  return episodes[index + 1]!.number;
}

export function avatarSrc(avatar: string): string {
  const match = /^avatar-(\d{1,2})$/.exec(avatar);
  const index = match ? Math.min(Math.max(Number(match[1]), 1), 10) : 1;
  return `/avatars/avatar-${index}.svg`;
}

export function ratingStars(score: number | null): string {
  if (!score) return "";
  return `${score}/10`;
}
