"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@ssa/ui";
import type { AnimeDetailDTO, ContinueWatchingDTO } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { useSession } from "@/lib/session";
import { formatDuration } from "@/lib/format";
import { PlayIcon } from "./icons";

interface ProgressInfo {
  positionSec: number;
  durationSec: number;
  completed: boolean;
}

export function EpisodeList({ anime }: { anime: AnimeDetailDTO }) {
  const { user, profile } = useSession();
  const [seasonNumber, setSeasonNumber] = useState<number>(anime.seasons[0]?.number ?? 1);
  const [hideFiller, setHideFiller] = useState(false);
  const [progress, setProgress] = useState<Record<number, ProgressInfo>>({});

  useEffect(() => {
    if (!user || !profile) {
      setProgress({});
      return;
    }
    let alive = true;
    api
      .continueWatching(profile.id)
      .then((response: { items: ContinueWatchingDTO[] }) => {
        if (!alive) return;
        const map: Record<number, ProgressInfo> = {};
        for (const entry of response.items) {
          if (entry.animeId !== anime.id) continue;
          map[entry.episodeId] = {
            positionSec: entry.positionSec,
            durationSec: entry.durationSec,
            completed: entry.completed
          };
        }
        setProgress(map);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [user, profile, anime.id]);

  const season = useMemo(
    () => anime.seasons.find((entry) => entry.number === seasonNumber) ?? anime.seasons[0],
    [anime.seasons, seasonNumber]
  );

  const episodes = useMemo(() => {
    if (!season) return [];
    return hideFiller ? season.episodes.filter((episode) => !episode.isFiller) : season.episodes;
  }, [season, hideFiller]);

  const fillerCount = season ? season.episodes.filter((episode) => episode.isFiller).length : 0;

  if (!season) {
    return <p className="ssa-hint">No episodes have been published yet.</p>;
  }

  const arcs = episodes.reduce<{ name: string; first: number; last: number }[]>((groups, episode, index) => {
    const name = episode.arc ?? "Main story";
    const previous = groups[groups.length - 1];
    if (previous && previous.name === name) {
      previous.last = index;
    } else {
      groups.push({ name, first: index, last: index });
    }
    return groups;
  }, []);

  const arcLabelFor = (index: number) => {
    const group = arcs.find((entry) => entry.first === index);
    if (!group) return null;
    const count = group.last - group.first + 1;
    return `${group.name} · ${count} episode${count === 1 ? "" : "s"}`;
  };

  return (
    <section aria-label="Episodes">
      <div className="ssa-season-bar">
        <div className="ssa-season-tabs" role="tablist" aria-label="Seasons">
          {anime.seasons.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={entry.number === season.number}
              className={`ssa-season-tab ${entry.number === season.number ? "is-active" : ""}`}
              onClick={() => setSeasonNumber(entry.number)}
            >
              Season {entry.number}
            </button>
          ))}
        </div>
        <label className="ssa-episode-filter">
          <input
            type="checkbox"
            checked={hideFiller}
            onChange={(event) => setHideFiller(event.target.checked)}
            style={{ accentColor: "var(--ssa-orange)" }}
          />
          Hide filler episodes{fillerCount > 0 ? ` (${fillerCount})` : ""}
        </label>
      </div>

      {season.synopsis ? <p className="ssa-hint" style={{ marginBottom: 14 }}>{season.synopsis}</p> : null}

      {episodes.length === 0 ? (
        <p className="ssa-hint">
          {hideFiller ? "Every episode this season is marked filler. Untick “Hide filler episodes” to see them." : "No episodes this season."}
        </p>
      ) : (
        <div className="ssa-episode-list">
          {episodes.map((episode, index) => {
            const arcLabel = arcLabelFor(index);
            const info = progress[episode.id] ?? episode.progress ?? null;
            const percent = info ? Math.min(100, Math.round((info.positionSec / Math.max(1, info.durationSec)) * 100)) : 0;
            return (
              <article key={episode.id} className={`ssa-episode ${episode.isFiller ? "is-filler" : ""}`}>
                {arcLabel ? (
                  <div className="ssa-arc-banner" style={{ gridColumn: "1 / -1" }}>
                    <span>{arcLabel}</span>
                  </div>
                ) : null}
                <Link href={`/watch/${anime.slug}?ep=${episode.id}`} className="ssa-episode__thumb" aria-label={`Play episode ${episode.number}: ${episode.title}`}>
                  {episode.thumb ? (
                    <img src={episode.thumb} alt="" loading="lazy" decoding="async" />
                  ) : (
                    <span className="ssa-episode__thumb-fallback" aria-hidden="true">
                      E{episode.number}
                    </span>
                  )}
                  <span className="ssa-episode__play">
                    <PlayIcon size={22} />
                  </span>
                  {info && percent > 0 && !info.completed ? (
                    <span className="ssa-episode__bar" aria-hidden="true">
                      <span style={{ width: `${percent}%` }} />
                    </span>
                  ) : null}
                </Link>
                <div className="ssa-episode__body">
                  <div className="ssa-episode__top">
                    <span className="ssa-episode__num">
                      S{season.number} · E{episode.number}
                    </span>
                    <Badge tone={episode.audioMode === "DUB" ? "dub" : "sub"}>{episode.audioMode}</Badge>
                    {episode.isFiller ? <Badge tone="filler">Filler</Badge> : null}
                    {info?.completed ? <Badge tone="success">Watched</Badge> : null}
                    {episode.arc ? <Badge tone="neutral">{episode.arc}</Badge> : null}
                  </div>
                  <h3 className="ssa-episode__title">
                    <Link href={`/watch/${anime.slug}?ep=${episode.id}`}>{episode.title}</Link>
                  </h3>
                  <p className="ssa-episode__synopsis">{episode.synopsis}</p>
                  <div className="ssa-episode__meta">
                    <span>{episode.durationSec > 0 ? formatDuration(episode.durationSec) : "—"}</span>
                    {episode.airDate ? (
                      <span>
                        {new Date(episode.airDate).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}
                      </span>
                    ) : null}
                    {episode.isFiller ? <span className="ssa-filler-note">Skips the main story</span> : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
