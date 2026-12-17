import type { CSSProperties } from "react";
import { cn } from "./cn";

export function Skeleton({ className, style }: { className?: string; style?: CSSProperties }) {
  return <div className={cn("ssa-skeleton", className)} style={style} aria-hidden="true" />;
}

export function CardSkeleton() {
  return (
    <div className="ssa-card" aria-hidden="true">
      <Skeleton style={{ aspectRatio: "16 / 9" }} />
      <Skeleton style={{ height: 14, width: "82%" }} />
      <Skeleton style={{ height: 11, width: "48%" }} />
    </div>
  );
}

export function RowSkeleton({ title = true, cards = 6 }: { title?: boolean; cards?: number }) {
  return (
    <section className="ssa-row" aria-hidden="true">
      {title && <Skeleton style={{ height: 20, width: 220, marginBottom: 16 }} />}
      <div className="ssa-row__track">
        {Array.from({ length: cards }).map((_, index) => (
          <CardSkeleton key={index} />
        ))}
      </div>
    </section>
  );
}

export function GridSkeleton({ cards = 12 }: { cards?: number }) {
  return (
    <div className="ssa-grid" aria-hidden="true">
      {Array.from({ length: cards }).map((_, index) => (
        <CardSkeleton key={index} />
      ))}
    </div>
  );
}

export function HeroSkeleton() {
  return (
    <div className="ssa-hero-skeleton" aria-hidden="true">
      <Skeleton style={{ height: "clamp(320px, 38vw, 520px)", borderRadius: 0 }} />
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div aria-hidden="true" style={{ display: "grid", gap: 24 }}>
      <Skeleton style={{ height: "clamp(240px, 32vw, 420px)", borderRadius: 0 }} />
      <div className="ssa-container" style={{ display: "grid", gap: 16 }}>
        <Skeleton style={{ height: 32, width: "42%" }} />
        <Skeleton style={{ height: 14, width: "70%" }} />
        <Skeleton style={{ height: 14, width: "58%" }} />
        <Skeleton style={{ height: 180 }} />
      </div>
    </div>
  );
}

export function PlayerSkeleton() {
  return (
    <div aria-hidden="true" style={{ display: "grid", gap: 16 }}>
      <Skeleton style={{ aspectRatio: "16 / 9", width: "100%", borderRadius: 8 }} />
      <Skeleton style={{ height: 24, width: "46%" }} />
      <Skeleton style={{ height: 14, width: "30%" }} />
    </div>
  );
}
