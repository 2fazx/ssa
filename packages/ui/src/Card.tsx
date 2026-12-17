import type { ElementType, ReactNode } from "react";
import { cn } from "./cn";

export interface CardProps {
  href: string;
  title: string;
  image: string;
  subtitle?: string;
  badges?: ReactNode;
  progress?: number;
  linkAs?: ElementType;
  className?: string;
  imageSizes?: string;
  playLabel?: string;
}

export function Card({
  href,
  title,
  image,
  subtitle,
  badges,
  progress,
  linkAs,
  className,
  imageSizes = "(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 15vw",
  playLabel = "Play"
}: CardProps) {
  const LinkTag = (linkAs ?? "a") as ElementType;
  const clamped = typeof progress === "number" ? Math.max(0, Math.min(100, progress)) : 0;
  return (
    <article className={cn("ssa-card", className)}>
      <LinkTag href={href} className="ssa-card__link">
        <div className="ssa-card__art">
          <img src={image} alt="" loading="lazy" decoding="async" sizes={imageSizes} />
          {badges ? <div className="ssa-card__badges">{badges}</div> : null}
          <span className="ssa-card__play" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M8 5v14l11-7z" />
            </svg>
            <span className="ssa-sr-only">{playLabel}</span>
          </span>
          {clamped > 0 ? (
            <div className="ssa-card__progress">
              <div className="ssa-card__progress-fill" style={{ width: `${clamped}%` }} />
            </div>
          ) : null}
        </div>
        <span className="ssa-card__title">{title}</span>
        {subtitle ? <span className="ssa-card__sub">{subtitle}</span> : null}
      </LinkTag>
    </article>
  );
}
