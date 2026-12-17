"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@ssa/ui";
import type { AnimeCardDTO } from "@ssa/shared";
import { PlayIcon, PlusIcon, BookmarkIcon, PauseIcon } from "./icons";

export type HeroItem = AnimeCardDTO & { synopsis: string; altTitles: string[] };

const ROTATE_MS = 8000;

export function HeroSlider({ items }: { items: HeroItem[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const hovered = useRef(false);
  const count = items.length;

  const go = useCallback(
    (next: number) => {
      if (count === 0) return;
      setIndex(((next % count) + count) % count);
    },
    [count]
  );

  useEffect(() => {
    if (paused || count <= 1) return;
    const timer = window.setInterval(() => {
      if (!hovered.current && document.visibilityState === "visible") {
        setIndex((current) => (current + 1) % count);
      }
    }, ROTATE_MS);
    return () => window.clearInterval(timer);
  }, [paused, count]);

  if (count === 0) return null;
  const item = items[index]!;

  return (
    <section
      className="ssa-hero"
      aria-roledescription="carousel"
      aria-label="Featured on SSA"
      onMouseEnter={() => {
        hovered.current = true;
      }}
      onMouseLeave={() => {
        hovered.current = false;
      }}
    >
      {items.map((entry, entryIndex) => (
        <div
          key={entry.id}
          className="ssa-hero__bg"
          style={{ opacity: entryIndex === index ? 1 : 0 }}
          aria-hidden={entryIndex !== index}
        >
          <img src={entry.banner} alt="" fetchPriority={entryIndex === 0 ? "high" : "low"} />
        </div>
      ))}

      <div className="ssa-hero__content">
        <div className="ssa-hero__inner" key={item.id}>
          <span className="ssa-hero__kicker">Featured on SSA</span>
          <h1 className="ssa-hero__title">{item.title}</h1>
          <div className="ssa-hero__meta">
            <span className="star" style={{ color: "var(--ssa-gold)", fontWeight: 800 }}>
              ★ {item.ratingAvg.toFixed(1)}
            </span>
            <span className="dot" aria-hidden="true" />
            <span>{item.year}</span>
            <span className="dot" aria-hidden="true" />
            <span>{item.episodeCount} episodes</span>
            <span className="dot" aria-hidden="true" />
            <span>{item.genres.slice(0, 3).join(" · ") || "Anime"}</span>
            <span className="dot" aria-hidden="true" />
            <span>{item.audioModes.join(" / ")}</span>
          </div>
          <p className="ssa-hero__synopsis">{item.synopsis}</p>
          <div className="ssa-inline" style={{ gap: 6 }}>
            {item.audioModes.map((mode) => (
              <Badge key={mode} tone={mode === "SUB" ? "sub" : "dub"}>
                {mode}
              </Badge>
            ))}
            <Badge tone="age">{item.ageRating}</Badge>
            {item.status === "AIRING" ? <Badge tone="new">Airing now</Badge> : null}
          </div>
          <div className="ssa-hero__actions">
            <Link href={`/watch/${item.slug}`} className="ssa-btn ssa-btn--primary ssa-btn--lg">
              <PlayIcon size={18} /> Start watching
            </Link>
            <Link href={`/series/${item.slug}`} className="ssa-btn ssa-btn--secondary ssa-btn--lg">
              <PlusIcon size={18} /> More details
            </Link>
            <Link href="/watchlist" className="ssa-btn ssa-btn--ghost ssa-btn--lg" aria-label="Open watchlist">
              <BookmarkIcon size={18} /> Watchlist
            </Link>
          </div>
          {count > 1 ? (
            <div className="ssa-hero__dots" role="tablist" aria-label="Choose featured title">
              {items.map((entry, entryIndex) => (
                <button
                  key={entry.id}
                  type="button"
                  role="tab"
                  aria-selected={entryIndex === index}
                  aria-label={`Show ${entry.title}`}
                  className={`ssa-hero__dot ${entryIndex === index ? "is-active" : ""}`}
                  onClick={() => go(entryIndex)}
                />
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {count > 1 ? (
        <button
          type="button"
          className="ssa-hero__pause"
          aria-label={paused ? "Resume featured rotation" : "Pause featured rotation"}
          onClick={() => setPaused((value) => !value)}
        >
          {paused ? <PlayIcon size={14} /> : <PauseIcon size={14} />}
        </button>
      ) : null}
    </section>
  );
}
