import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "./cn";

export type BadgeTone = "neutral" | "age" | "sub" | "dub" | "new" | "success" | "gold" | "error" | "filler";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  children: ReactNode;
}

export function Badge({ tone = "neutral", className, children, ...rest }: BadgeProps) {
  return (
    <span className={cn("ssa-badge", `ssa-badge--${tone}`, className)} {...rest}>
      {children}
    </span>
  );
}

export function AudioBadge({ mode }: { mode: "SUB" | "DUB" }) {
  return <Badge tone={mode === "SUB" ? "sub" : "dub"}>{mode}</Badge>;
}
