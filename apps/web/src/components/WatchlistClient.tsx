"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge, EmptyState, Skeleton, useToast } from "@ssa/ui";
import type { WatchStatus, WatchlistItemDTO } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { useSession } from "@/lib/session";
import { statusLabel } from "@/lib/format";
import { BookmarkIcon, PlayIcon } from "./icons";

const FILTERS: { value: WatchStatus | "ALL"; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "WATCHING", label: "Watching" },
  { value: "PLANNED", label: "Planned" },
  { value: "COMPLETED", label: "Completed" },
  { value: "ON_HOLD", label: "On hold" },
  { value: "DROPPED", label: "Dropped" }
];

const STATUS_OPTIONS: WatchStatus[] = ["WATCHING", "PLANNED", "COMPLETED", "ON_HOLD", "DROPPED"];
const WATCH_STATUS_LABELS: Record<WatchStatus, string> = {
  WATCHING: "Watching",
  PLANNED: "Planned",
  COMPLETED: "Completed",
  ON_HOLD: "On hold",
  DROPPED: "Dropped"
};

export function WatchlistClient() {
  const router = useRouter();
  const toast = useToast();
  const { user, profile, loading } = useSession();
  const [items, setItems] = useState<WatchlistItemDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<WatchStatus | "ALL">("ALL");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!profile) {
      setItems(null);
      return;
    }
    setError(null);
    api
      .watchlist(profile.id)
      .then((response) => setItems(response.items))
      .catch((cause) => {
        setError((cause as Error).message || "Could not load your watchlist");
        setItems([]);
      });
  }, [profile]);

  useEffect(() => {
    load();
  }, [load, profile?.id]);

  // Watchlist is a protected page: send anonymous visitors to sign in and back.
  useEffect(() => {
    if (!loading && !user) router.replace("/login?next=/watchlist");
  }, [loading, user, router]);

  const filtered = useMemo(() => (items ?? []).filter((item) => filter === "ALL" || item.status === filter), [items, filter]);

  const counts = useMemo(() => {
    const map: Record<string, number> = { ALL: items?.length ?? 0 };
    for (const status of STATUS_OPTIONS) map[status] = 0;
    for (const item of items ?? []) map[item.status] = (map[item.status] ?? 0) + 1;
    return map;
  }, [items]);

  const changeStatus = async (id: string, status: WatchStatus) => {
    const previous = items;
    setItems((current) => (current ?? []).map((entry) => (entry.id === id ? { ...entry, status } : entry)));
    setBusyId(id);
    try {
      await api.updateWatchlist(id, status);
    } catch (cause) {
      setItems(previous ?? []);
      toast.error((cause as Error).message || "Could not update the status");
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (id: string) => {
    const previous = items;
    setItems((current) => (current ?? []).filter((entry) => entry.id !== id));
    try {
      await api.removeFromWatchlist(id);
      toast.toast("Removed from watchlist");
    } catch (cause) {
      setItems(previous ?? []);
      toast.error((cause as Error).message || "Could not remove the item");
    }
  };

  if (loading) {
    return (
      <div className="ssa-container ssa-page" aria-busy="true">
        <Skeleton className="ssa-skeleton--title" />
        <div className="ssa-stack" style={{ marginTop: 24 }}>
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} style={{ height: 154 }} />
          ))}
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="ssa-container ssa-page" aria-busy="true">
        <Skeleton className="ssa-skeleton--title" />
        <div className="ssa-stack" style={{ marginTop: 24 }}>
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} style={{ height: 154 }} />
          ))}
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="ssa-container ssa-page">
        <EmptyState
          icon={<BookmarkIcon size={40} />}
          title="Pick a profile to see your watchlist"
          body="Watchlists belong to a profile. Choose or create a profile from the account menu, then come back."
          action={
            <Link href="/account" className="ssa-btn ssa-btn--primary ssa-btn--lg">
              Account settings
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="ssa-container ssa-page">
      <div className="ssa-page-head">
        <nav className="ssa-breadcrumb" aria-label="Breadcrumb">
          <Link href="/">Home</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">Watchlist</span>
        </nav>
        <h1 className="ssa-page-title">{profile.name}&apos;s watchlist</h1>
        <p className="ssa-page-sub">Everything you have queued up on SSA. Statuses save instantly.</p>
      </div>

      <div className="ssa-chip-row" role="tablist" aria-label="Filter watchlist by status" style={{ marginBottom: 20 }}>
        {FILTERS.map((entry) => (
          <button
            key={entry.value}
            type="button"
            role="tab"
            aria-selected={filter === entry.value}
            className={`ssa-chip ${filter === entry.value ? "is-active" : ""}`}
            onClick={() => setFilter(entry.value)}
          >
            {entry.label}
            <span style={{ opacity: 0.7, fontWeight: 600 }}>{counts[entry.value] ?? 0}</span>
          </button>
        ))}
      </div>

      {error ? (
        <EmptyState
          title="Could not load your watchlist"
          body={error}
          action={
            <button type="button" className="ssa-btn ssa-btn--primary" onClick={load}>
              Retry
            </button>
          }
        />
      ) : items === null ? (
        <div className="ssa-stack">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} style={{ height: 154 }} />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<BookmarkIcon size={40} />}
          title={items.length === 0 ? "Nothing saved yet" : "Nothing in this status"}
          body={
            items.length === 0
              ? "Browse the catalog and hit Add to watchlist on anything that catches your eye."
              : "Switch to another status tab to see the rest of your list."
          }
          action={
            <Link href="/browse" className="ssa-btn ssa-btn--primary">
              Browse anime
            </Link>
          }
        />
      ) : (
        <div className="ssa-watchlist-grid">
          {filtered.map((item) => (
            <article key={item.id} className="ssa-watchlist-card">
              <img src={item.anime.poster} alt={`${item.anime.title} poster`} loading="lazy" />
              <div className="ssa-watchlist-card__info">
                <h3>
                  <Link href={`/series/${item.anime.slug}`}>{item.anime.title}</Link>
                </h3>
                <div className="ssa-inline" style={{ gap: 6 }}>
                  <Badge tone={item.anime.status === "AIRING" ? "new" : "neutral"}>{statusLabel(item.anime.status)}</Badge>
                  <Badge tone="age">{item.anime.ageRating}</Badge>
                  {item.anime.audioModes.map((mode) => (
                    <Badge key={mode} tone={mode === "DUB" ? "dub" : "sub"}>
                      {mode}
                    </Badge>
                  ))}
                </div>
                <p>
                  ★ {item.anime.ratingAvg.toFixed(1)} · {item.anime.year} · {item.anime.genres.slice(0, 3).join(", ") || "Anime"} ·{" "}
                  {item.anime.episodeCount} episodes
                </p>
              </div>
              <div className="ssa-watchlist-card__actions">
                <Link href={`/watch/${item.anime.slug}`} className="ssa-btn ssa-btn--primary ssa-btn--sm">
                  <PlayIcon size={14} /> Watch
                </Link>
                <label className="ssa-sr-only" htmlFor={`status-${item.id}`}>
                  Status for {item.anime.title}
                </label>
                <select
                  id={`status-${item.id}`}
                  className="ssa-select"
                  style={{ width: "auto", fontSize: 13 }}
                  value={item.status}
                  disabled={busyId === item.id}
                  onChange={(event) => void changeStatus(item.id, event.target.value as WatchStatus)}
                >
                  {STATUS_OPTIONS.map((status) => (
                    <option key={status} value={status}>
                      {WATCH_STATUS_LABELS[status]}
                    </option>
                  ))}
                </select>
                <button type="button" className="ssa-btn ssa-btn--ghost ssa-btn--sm" onClick={() => void remove(item.id)}>
                  Remove
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
