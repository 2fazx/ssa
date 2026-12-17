"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@ssa/ui";
import type { AnimeDetailDTO, WatchStatus, WatchlistItemDTO } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { useSession } from "@/lib/session";
import { BookmarkIcon, CheckIcon, PlayIcon, ShareIcon } from "./icons";

const STATUS_LABEL: Record<WatchStatus, string> = {
  WATCHING: "Watching",
  PLANNED: "Planned",
  COMPLETED: "Completed",
  ON_HOLD: "On hold",
  DROPPED: "Dropped"
};

export function SeriesActions({ anime }: { anime: AnimeDetailDTO }) {
  const router = useRouter();
  const toast = useToast();
  const { user, profile } = useSession();
  const [item, setItem] = useState<WatchlistItemDTO | null>(null);
  const [busy, setBusy] = useState(false);
  const [nextEpisodeId, setNextEpisodeId] = useState<number | null>(null);
  const [continueLabel, setContinueLabel] = useState<string | null>(null);
  const [rating, setRating] = useState<number | null>(anime.userRating);
  const [ratingBusy, setRatingBusy] = useState(false);

  const flatEpisodes = useMemo(
    () => anime.seasons.flatMap((season) => season.episodes.map((episode) => ({ ...episode, seasonNumber: season.number }))),
    [anime.seasons]
  );
  const firstEpisode = flatEpisodes[0] ?? null;

  useEffect(() => {
    if (!user || !profile) {
      setItem(null);
      setNextEpisodeId(null);
      setContinueLabel(null);
      return;
    }
    let alive = true;
    Promise.all([
      api.watchlist(profile.id).catch(() => ({ items: [] as WatchlistItemDTO[] })),
      api.continueWatching(profile.id).catch(() => ({ items: [] }))
    ]).then(([list, progress]) => {
      if (!alive) return;
      setItem(list.items.find((entry) => entry.anime.id === anime.id) ?? null);
      const current = progress.items.find((entry) => entry.animeId === anime.id);
      if (current) {
        if (current.completed && current.nextEpisodeId) {
          setNextEpisodeId(current.nextEpisodeId);
          setContinueLabel(`Continue S${current.nextSeasonNumber ?? current.seasonNumber} E${current.nextEpisodeNumber ?? current.episodeNumber + 1}`);
        } else if (!current.completed) {
          setNextEpisodeId(current.episodeId);
          setContinueLabel(`Resume S${current.seasonNumber} E${current.episodeNumber}`);
        }
      }
    });
    return () => {
      alive = false;
    };
  }, [user, profile, anime.id]);

  const watchHref = `/watch/${anime.slug}${nextEpisodeId ? `?ep=${nextEpisodeId}` : firstEpisode ? `?ep=${firstEpisode.id}` : ""}`;

  const add = async () => {
    if (!user || !profile) {
      router.push(`/login?next=/series/${anime.slug}`);
      return;
    }
    setBusy(true);
    try {
      const { item: created } = await api.addToWatchlist({ profileId: profile.id, animeId: anime.id, status: "WATCHING" });
      setItem(created);
      toast.success("Added to your watchlist");
    } catch (cause) {
      toast.error((cause as Error).message || "Could not update the watchlist");
    } finally {
      setBusy(false);
    }
  };

  const changeStatus = async (status: WatchStatus) => {
    if (!item) return;
    const previous = item;
    setItem({ ...item, status });
    try {
      const { item: updated } = await api.updateWatchlist(item.id, status);
      setItem(updated);
    } catch (cause) {
      setItem(previous);
      toast.error((cause as Error).message || "Could not update the status");
    }
  };

  const remove = async () => {
    if (!item) return;
    setBusy(true);
    try {
      await api.removeFromWatchlist(item.id);
      setItem(null);
      toast.toast("Removed from watchlist");
    } catch (cause) {
      toast.error((cause as Error).message || "Could not remove the item");
    } finally {
      setBusy(false);
    }
  };

  const rate = async (score: number) => {
    if (!user || !profile) {
      router.push(`/login?next=/series/${anime.slug}`);
      return;
    }
    const previous = rating;
    setRating(score);
    setRatingBusy(true);
    try {
      await api.rate({ profileId: profile.id, animeId: anime.id, score });
      toast.success(`Rated ${score}/10`);
    } catch (cause) {
      setRating(previous);
      toast.error((cause as Error).message || "Could not save the rating");
    } finally {
      setRatingBusy(false);
    }
  };

  const share = async () => {
    const url = typeof window !== "undefined" ? window.location.href : "";
    try {
      if (navigator.share) {
        await navigator.share({ title: anime.title, url });
      } else {
        await navigator.clipboard.writeText(url);
        toast.success("Link copied");
      }
    } catch {
      // Share sheet dismissed.
    }
  };

  const inList = Boolean(item);

  return (
    <div className="ssa-detail__actions">
      <Link href={watchHref} className="ssa-btn ssa-btn--primary ssa-btn--lg" aria-label={`Watch ${anime.title}`}>
        <PlayIcon size={18} /> {continueLabel ?? "Start watching"}
      </Link>

      {inList && item ? (
        <div className="ssa-inline">
          <label className="ssa-sr-only" htmlFor="watchlist-status">
            Watchlist status
          </label>
          <select
            id="watchlist-status"
            className="ssa-select"
            style={{ width: "auto", minWidth: 150 }}
            value={item.status}
            onChange={(event) => void changeStatus(event.target.value as WatchStatus)}
          >
            {(Object.keys(STATUS_LABEL) as WatchStatus[]).map((status) => (
              <option key={status} value={status}>
                {STATUS_LABEL[status]}
              </option>
            ))}
          </select>
          <button type="button" className="ssa-btn ssa-btn--secondary ssa-btn--lg" onClick={() => void remove()} disabled={busy}>
            <CheckIcon size={18} /> In watchlist
          </button>
        </div>
      ) : (
        <button type="button" className="ssa-btn ssa-btn--secondary ssa-btn--lg" onClick={() => void add()} disabled={busy}>
          <BookmarkIcon size={18} /> Add to watchlist
        </button>
      )}

      <button type="button" className="ssa-btn ssa-btn--ghost ssa-btn--lg" onClick={() => void share()} aria-label="Share this title">
        <ShareIcon size={18} /> Share
      </button>

      <div className="ssa-inline" style={{ gap: 8, marginLeft: 4 }}>
        <div className="ssa-rating" role="group" aria-label={`Rate ${anime.title} out of 10`}>
          {Array.from({ length: 10 }, (_, index) => index + 1).map((score) => (
            <button
              key={score}
              type="button"
              className={`ssa-rating__star ${rating !== null && score <= rating ? "is-on" : ""}`}
              aria-label={`${score} out of 10`}
              aria-pressed={rating === score}
              disabled={ratingBusy}
              onClick={() => void rate(score)}
            >
              ★
            </button>
          ))}
        </div>
        <span className="ssa-hint">{rating ? `Your rating: ${rating}/10` : "Rate this title"}</span>
      </div>
    </div>
  );
}
