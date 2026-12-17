import { cn } from "./cn";

export interface ProgressBarProps {
  value: number;
  label?: string;
  thick?: boolean;
  className?: string;
}

export function ProgressBar({ value, label = "Playback progress", thick = false, className }: ProgressBarProps) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  return (
    <div
      className={cn("ssa-progress", thick && "ssa-progress--thick", className)}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
    >
      <div className="ssa-progress__bar" style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function ProgressRing({ value, label }: { value: number; label: string }) {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  return (
    <div
      className="ssa-progress--ring"
      style={{ ["--ssa-progress" as string]: clamped }}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
    />
  );
}
