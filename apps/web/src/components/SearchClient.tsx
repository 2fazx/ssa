"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { EmptyState, Skeleton } from "@ssa/ui";
import type { AnimeCardDTO, Paginated, SortKey } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { useSession } from "@/lib/session";
import { AnimeCard } from "./AnimeCard";
import { SearchIcon } from "./icons";

const SORTS: { value: SortKey; label: string }[] = [
  { value: "popular", label: "Most popular" },
  { value: "rating", label: "Highest rated" },
  { value: "newest", label: "Newest" },
  { value: "az", label: "A – Z" }
];
const PER_PAGE = 24;
const RECENT_KEY = "ssa.recentSearches";

export function SearchClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { profile } = useSession();
  const q = (searchParams.get("q") ?? "").trim();
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const sort = (searchParams.get("sort") as SortKey | null) ?? "popular";
  const [draft, setDraft] = useState(q);
  const [data, setData] = useState<Paginated<AnimeCardDTO> | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>([]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(RECENT_KEY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      if (Array.isArray(parsed)) setRecent(parsed.filter((entry): entry is string => typeof entry === "string").slice(0, 8));
    } catch {
      setRecent([]);
    }
  }, []);

  useEffect(() => {
    setDraft(q);
    if (!q) {
      setData(null);
      setLoading(false);
      return;
    }
    try {
      const raw = window.localStorage.getItem(RECENT_KEY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      const list = Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
      const next = [q, ...list.filter((entry) => entry.toLowerCase() !== q.toLowerCase())].slice(0, 8);
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      setRecent(next);
    } catch {
      // Storage unavailable; recent searches are optional.
    }
  }, [q]);

  useEffect(() => {
    if (!q) return;
    let alive = true;
    setLoading(true);
    setError(null);
    api
      .search({ q, page, perPage: PER_PAGE, sort, profileId: profile?.id })
      .then((result) => {
        if (alive) setData(result);
      })
      .catch((cause) => {
        if (alive) {
          setError((cause as Error).message || "Search is unavailable right now");
          setData(null);
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [q, page, sort, profile?.id]);

  const navigate = (patch: { q?: string; sort?: SortKey; page?: number }) => {
    const next = new URLSearchParams();
    const nextQ = patch.q ?? q;
    if (nextQ) next.set("q", nextQ);
    const nextSort = patch.sort ?? sort;
    if (nextSort && nextSort !== "popular") next.set("sort", nextSort);
    const nextPage = patch.page ?? 1;
    if (nextPage > 1) next.set("page", String(nextPage));
    router.push(next.toString() ? `/search?${next.toString()}` : "/search");
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    navigate({ q: draft.trim(), page: 1 });
  };

  const pages = useMemo(() => (data ? Array.from({ length: data.totalPages }, (_, index) => index + 1) : []), [data]);

  return (
    <div className="ssa-container ssa-page">
      <div className="ssa-page-head">
        <h1 className="ssa-page-title">{q ? `Search results for “${q}”` : "Search SSA"}</h1>
        <p className="ssa-page-sub">Find anime by title, studio, genre or synopsis. Press / anywhere to open quick search.</p>
      </div>

      <form className="ssa-inline" onSubmit={submit} role="search" style={{ marginBottom: 22, maxWidth: 640 }}>
        <label className="ssa-sr-only" htmlFor="search-page-input">
          Search the SSA catalog
        </label>
        <input
          id="search-page-input"
          className="ssa-input"
          style={{ flex: 1, minWidth: 220, fontSize: 16, height: 48 }}
          placeholder="Search titles, studios, genres…"
          value={draft}
          autoComplete="off"
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="submit" className="ssa-btn ssa-btn--primary ssa-btn--lg">
          <SearchIcon size={18} /> Search
        </button>
      </form>

      {!q ? (
        <div className="ssa-stack">
          {recent.length > 0 ? (
            <div>
              <h2 className="ssa-filters__title" style={{ marginBottom: 10 }}>
                Recent searches
              </h2>
              <div className="ssa-chip-row">
                {recent.map((entry) => (
                  <Link key={entry} href={`/search?q=${encodeURIComponent(entry)}`} className="ssa-chip">
                    {entry}
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
          <EmptyState
            icon={<SearchIcon size={40} />}
            title="What do you want to watch?"
            body="Try a genre like “fantasy” or “sci-fi”, a mood, or jump straight into the full catalog."
            action={
              <Link href="/browse" className="ssa-btn ssa-btn--primary">
                Browse everything
              </Link>
            }
          />
        </div>
      ) : (
        <>
          <div className="ssa-toolbar">
            <span className="ssa-result-count" aria-live="polite">
              {loading ? "Searching…" : data ? (
                <>
                  <strong>{data.total}</strong> result{data.total === 1 ? "" : "s"}
                </>
              ) : (
                ""
              )}
            </span>
            <div className="ssa-inline">
              <label className="ssa-label" htmlFor="search-sort">
                Sort
              </label>
              <select id="search-sort" className="ssa-select" style={{ width: "auto" }} value={sort} onChange={(event) => navigate({ sort: event.target.value as SortKey, page: 1 })}>
                {SORTS.map((entry) => (
                  <option key={entry.value} value={entry.value}>
                    {entry.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {error ? (
            <EmptyState
              title="Search failed"
              body={error}
              action={
                <button type="button" className="ssa-btn ssa-btn--primary" onClick={() => navigate({ q, page })}>
                  Try again
                </button>
              }
            />
          ) : loading ? (
            <div className="ssa-grid ssa-grid--cards" aria-busy="true">
              {Array.from({ length: 12 }).map((_, index) => (
                <Skeleton key={index} className="ssa-skeleton--poster" />
              ))}
            </div>
          ) : !data || data.items.length === 0 ? (
            <EmptyState
              icon={<SearchIcon size={40} />}
              title={`No results for “${q}”`}
              body="Check the spelling, try a shorter phrase, or browse by genre instead."
              action={
                <Link href="/browse" className="ssa-btn ssa-btn--primary">
                  Browse the catalog
                </Link>
              }
            />
          ) : (
            <>
              <div className="ssa-grid ssa-grid--cards">
                {data.items.map((anime) => (
                  <AnimeCard key={anime.id} anime={anime} />
                ))}
              </div>
              {data.totalPages > 1 ? (
                <nav className="ssa-pagination" aria-label="Search pagination">
                  <button type="button" className="ssa-pagination__page" disabled={page <= 1} onClick={() => navigate({ page: page - 1 })}>
                    ← Prev
                  </button>
                  {pages.map((entry) => (
                    <button
                      key={entry}
                      type="button"
                      className={`ssa-pagination__page ${entry === page ? "is-active" : ""}`}
                      aria-current={entry === page ? "page" : undefined}
                      onClick={() => navigate({ page: entry })}
                    >
                      {entry}
                    </button>
                  ))}
                  <button type="button" className="ssa-pagination__page" disabled={page >= data.totalPages} onClick={() => navigate({ page: page + 1 })}>
                    Next →
                  </button>
                </nav>
              ) : null}
            </>
          )}
        </>
      )}
    </div>
  );
}
