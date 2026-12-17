"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CarouselRow, Skeleton } from "@ssa/ui";
import type { ContinueWatchingDTO } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { useSession } from "@/lib/session";
import { progressPercent } from "@ssa/shared";
import { PlayIcon } from "./icons";

export function ContinueWatchingRow() {
  const { profile, user } = useSession();
  const [items, setItems] = useState<ContinueWatchingDTO[] | null>(null);

  useEffect(() => {
    if (!user || !profile) {
      setItems(null);
      return;
    }
    let alive = true;
    api
      .continueWatching(profile.id)
      .then((response) => {
        if (alive) setItems(response.items);
      })
      .catch(() => {
        if (alive) setItems([]);
      });
    return () => {
      alive = false;
    };
  }, [user, profile]);

  if (!user || !profile || items === null || items.length === 0) return null;

  return (
    <CarouselRow
      title="Continue watching"
      subtitle={`Picking up where ${profile.name} left off`}
      ariaLabel="Continue watching"
    >
      {items.map((item) => {
        const href = item.completed
          ? item.nextEpisodeId
            ? `/watch/${item.slug}?ep=${item.nextEpisodeId}`
            : `/series/${item.slug}`
          : `/watch/${item.slug}?ep=${item.episodeId}`;
        const percent = progressPercent(item.positionSec, item.durationSec);
        return (
          <article key={`${item.animeId}-${item.episodeId}`} className="ssa-card ssa-continue-card">
            <Link href={href} className="ssa-card__link">
              <div className="ssa-card__art ssa-continue-card__art">
                <img src={item.banner} alt="" loading="lazy" decoding="async" />
                <span className="ssa-continue-card__play" aria-hidden="true">
                  <PlayIcon size={20} />
                </span>
                <span className="ssa-continue-card__ep">
                  {item.completed ? "Next up" : `S${item.seasonNumber} E${item.episodeNumber}`}
                </span>
                <div className="ssa-card__progress" aria-hidden="true">
                  <div className="ssa-card__progress-fill" style={{ width: `${item.completed ? 0 : Math.max(4, percent)}%` }} />
                </div>
              </div>
              <span className="ssa-card__title">{item.title}</span>
              <span className="ssa-card__sub">{item.episodeTitle}</span>
            </Link>
          </article>
        );
      })}
    </CarouselRow>
  );
}

export function ContinueWatchingSkeleton() {
  return (
    <div className="ssa-container" style={{ padding: "24px" }}>
      <Skeleton className="ssa-skeleton--title" />
      <div className="ssa-grid">
        {Array.from({ length: 5 }).map((_, index) => (
          <Skeleton key={index} className="ssa-skeleton--poster" />
        ))}
      </div>
    </div>
  );
}
