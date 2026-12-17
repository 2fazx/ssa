"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "./cn";

export interface CarouselRowProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  ariaLabel?: string;
  className?: string;
}

function Chevron({ direction }: { direction: "left" | "right" }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {direction === "left" ? <path d="m15 18-6-6 6-6" /> : <path d="m9 18 6-6-6-6" />}
    </svg>
  );
}

export function CarouselRow({ title, subtitle, action, children, ariaLabel, className }: CarouselRowProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const update = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const max = track.scrollWidth - track.clientWidth;
    setCanLeft(track.scrollLeft > 4);
    setCanRight(track.scrollLeft < max - 4);
  }, []);

  useEffect(() => {
    update();
    const track = trackRef.current;
    if (!track) return;
    const observer = new ResizeObserver(update);
    observer.observe(track);
    for (const child of Array.from(track.children)) observer.observe(child);
    return () => observer.disconnect();
  }, [update, children]);

  const scrollBy = (direction: 1 | -1) => {
    const track = trackRef.current;
    if (!track) return;
    track.scrollBy({ left: direction * Math.max(320, track.clientWidth * 0.82), behavior: "smooth" });
  };

  return (
    <section
      className={cn("ssa-row", className)}
      data-can-left={canLeft}
      data-can-right={canRight}
      aria-label={ariaLabel ?? title}
    >
      <div className="ssa-row__head">
        <div>
          <h2 className="ssa-row__title">{title}</h2>
          {subtitle ? <p className="ssa-row__subtitle">{subtitle}</p> : null}
        </div>
        {action ? <div className="ssa-row__actions">{action}</div> : null}
      </div>
      <div className="ssa-row__viewport">
        <div className="ssa-row__fade ssa-row__fade--left" aria-hidden="true" />
        <div className="ssa-row__fade ssa-row__fade--right" aria-hidden="true" />
        <button
          type="button"
          className="ssa-row__nav ssa-row__nav--prev"
          onClick={() => scrollBy(-1)}
          disabled={!canLeft}
          aria-label={`Scroll ${title} left`}
        >
          <Chevron direction="left" />
        </button>
        <div className="ssa-row__track" ref={trackRef} onScroll={update} tabIndex={0} role="region" aria-label={`${title} carousel`}>
          {children}
        </div>
        <button
          type="button"
          className="ssa-row__nav ssa-row__nav--next"
          onClick={() => scrollBy(1)}
          disabled={!canRight}
          aria-label={`Scroll ${title} right`}
        >
          <Chevron direction="right" />
        </button>
      </div>
    </section>
  );
}
