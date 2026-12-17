"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { EmptyState, Skeleton } from "@ssa/ui";
import type { AnimeCardDTO, GenreDTO, Paginated, SortKey } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { useSession } from "@/lib/session";
import { AnimeCard } from "./AnimeCard";
import { SearchIcon } from "./icons";

const SORTS: { value: SortKey; label: string }[] = [
  { value: "popular", label: "Popularity" },
  { value: "newest", label: "Newest" },
  { value: "rating", label: "Rating" },
  { value: "az", label: "A – Z" }
];
const SEASONS = ["WINTER", "SPRING", "SUMMER", "FALL"] as const;
const STATUSES = [
  { value: "AIRING", label: "Airing" },
  { value: "FINISHED", label: "Finished" },
  { value: "UPCOMING", label: "Upcoming" }
];
const YEARS = Array.from({ length: 12 }, (_, index) => new Date().getFullYear() + 1 - index);
const PER_PAGE = 24;

function pageWindow(page: number, totalPages: number): number[] {
  const pages = new Set<number>([1, totalPages, page - 1, page, page + 1]);
  return [...pages].filter((entry) => entry >= 1 && entry <= totalPages).sort((a, b) => a - b);
}

export function BrowseClient({ genres }: { genres: GenreDTO[] }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { profile } = useSession();

  const [data, setData] = useState<Paginated<AnimeCardDTO> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [queryDraft, setQueryDraft] = useState(searchParams.get("q") ?? "");

  const params = useMemo(() => {
    const get = (key: string) => searchParams.get(key) ?? "";
    return {
      q: get("q").trim(),
      genres: get("genres")
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean),
      season: get("season"),
      year: get("year"),
      status: get("status"),
      audio: get("audio"),
      sort: (get("sort") || "popular") as SortKey,
      page: Math.max(1, Number(get("page") || "1") || 1)
    };
  }, [searchParams]);

  useEffect(() => {
    setQueryDraft(params.q);
  }, [params.q]);

  const buildHref = useCallback(
    (patch: Record<string, string | number | string[] | null | undefined>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) {
          next.delete(key);
        } else if (Array.isArray(value)) {
          next.set(key, value.join(","));
        } else {
          next.set(key, String(value));
        }
      }
      if (!("page" in patch)) next.delete("page");
      const text = next.toString();
      return text ? `/browse?${text}` : "/browse";
    },
    [searchParams]
  );

  const apply = useCallback((patch: Record<string, string | number | string[] | null | undefined>) => {
    router.push(buildHref(patch), { scroll: false });
  }, [buildHref, router]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    const request = params.q
      ? api.search({
          q: params.q,
          genres: params.genres,
          season: params.season || undefined,
          year: params.year ? Number(params.year) : undefined,
          status: params.status || undefined,
          audio: params.audio || undefined,
          sort: params.sort,
          page: params.page,
          perPage: PER_PAGE,
          profileId: profile?.id
        })
      : api.anime({
          genres: params.genres,
          season: params.season || undefined,
          year: params.year ? Number(params.year) : undefined,
          status: params.status || undefined,
          audio: params.audio || undefined,
          sort: params.sort,
          page: params.page,
          perPage: PER_PAGE,
          profileId: profile?.id
        });
    request
      .then((result) => {
        if (alive) setData(result);
      })
      .catch((cause) => {
        if (alive) {
          setError((cause as Error).message || "Could not load the catalog");
          setData(null);
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [params, profile?.id]);

  const toggleGenre = (slug: string) => {
    const next = params.genres.includes(slug)
      ? params.genres.filter((entry) => entry !== slug)
      : [...params.genres, slug];
    apply({ genres: next });
  };

  const toggleValue = (key: "season" | "status" | "audio", value: string) => {
    const current = searchParams.get(key) ?? "";
    apply({ [key]: current === value ? null : value });
  };

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    apply({ q: queryDraft.trim() || null });
  };

  const activeFilterCount =
    params.genres.length +
    (params.season ? 1 : 0) +
    (params.year ? 1 : 0) +
    (params.status ? 1 : 0) +
    (params.audio ? 1 : 0);

  const pages = data ? pageWindow(params.page, data.totalPages) : [];

  return (
    <div className="ssa-container ssa-page">
      <div className="ssa-page-head">
        <nav className="ssa-breadcrumb" aria-label="Breadcrumb">
          <Link href="/">Home</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">Browse</span>
        </nav>
        <h1 className="ssa-page-title">{params.q ? `Results for “${params.q}”` : "Browse anime"}</h1>
        <p className="ssa-page-sub">
          Every title on SSA is free to watch. Filter by genre, season, year, status and audio.
        </p>
      </div>

      <form className="ssa-inline" onSubmit={submitSearch} style={{ marginBottom: 18, maxWidth: 560 }} role="search">
        <label className="ssa-sr-only" htmlFor="browse-search">
          Search the catalog
        </label>
        <input
          id="browse-search"
          className="ssa-input"
          style={{ flex: 1, minWidth: 200 }}
          placeholder="Search titles, studios, genres"
          value={queryDraft}
          onChange={(event) => setQueryDraft(event.target.value)}
        />
        <button type="submit" className="ssa-btn ssa-btn--primary">
          <SearchIcon size={16} /> Search
        </button>
        {params.q ? (
          <button
            type="button"
            className="ssa-btn ssa-btn--ghost"
            onClick={() => {
              setQueryDraft("");
              apply({ q: null });
            }}
          >
            Clear
          </button>
        ) : null}
      </form>

      <div className="ssa-browse">
        <aside className={`ssa-filters ${filtersOpen ? "is-open" : ""}`} aria-label="Filters">
          <div className="ssa-filters__group">
            <span className="ssa-filters__title">Genre</span>
            <div className="ssa-filters__options">
              {genres.map((genre) => (
                <button
                  key={genre.id}
                  type="button"
                  className={`ssa-filter-chip ${params.genres.includes(genre.slug) ? "is-active" : ""}`}
                  aria-pressed={params.genres.includes(genre.slug)}
                  onClick={() => toggleGenre(genre.slug)}
                >
                  {genre.name}
                </button>
              ))}
            </div>
          </div>

          <div className="ssa-filters__group">
            <span className="ssa-filters__title">Season</span>
            <div className="ssa-filters__options">
              {SEASONS.map((season) => (
                <button
                  key={season}
                  type="button"
                  className={`ssa-filter-chip ${params.season === season ? "is-active" : ""}`}
                  aria-pressed={params.season === season}
                  onClick={() => toggleValue("season", season)}
                >
                  {season.charAt(0) + season.slice(1).toLowerCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="ssa-filters__group">
            <span className="ssa-filters__title">Year</span>
            <select
              className="ssa-select"
              aria-label="Year"
              value={params.year}
              onChange={(event) => apply({ year: event.target.value || null })}
            >
              <option value="">Any year</option>
              {YEARS.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
          </div>

          <div className="ssa-filters__group">
            <span className="ssa-filters__title">Status</span>
            <div className="ssa-filters__options">
              {STATUSES.map((status) => (
                <button
                  key={status.value}
                  type="button"
                  className={`ssa-filter-chip ${params.status === status.value ? "is-active" : ""}`}
                  aria-pressed={params.status === status.value}
                  onClick={() => toggleValue("status", status.value)}
                >
                  {status.label}
                </button>
              ))}
            </div>
          </div>

          <div className="ssa-filters__group">
            <span className="ssa-filters__title">Audio</span>
            <div className="ssa-filters__options">
              {["SUB", "DUB"].map((audio) => (
                <button
                  key={audio}
                  type="button"
                  className={`ssa-filter-chip ${params.audio === audio ? "is-active" : ""}`}
                  aria-pressed={params.audio === audio}
                  onClick={() => toggleValue("audio", audio)}
                >
                  {audio === "SUB" ? "Subtitled" : "Dubbed"}
                </button>
              ))}
            </div>
          </div>

          {activeFilterCount > 0 ? (
            <button type="button" className="ssa-btn ssa-btn--secondary ssa-btn--sm" onClick={() => router.push(buildHref({ genres: null, season: null, year: null, status: null, audio: null }), { scroll: false })}>
              Clear {activeFilterCount} filter{activeFilterCount === 1 ? "" : "s"}
            </button>
          ) : null}
        </aside>

        <section aria-label="Catalog results">
          <div className="ssa-toolbar">
            <div className="ssa-inline">
              <button
                type="button"
                className="ssa-btn ssa-btn--secondary ssa-btn--sm ssa-filters__toggle"
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen((open) => !open)}
              >
                Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
              </button>
              <span className="ssa-result-count" aria-live="polite">
                {loading ? (
                  "Loading…"
                ) : data ? (
                  <>
                    <strong>{data.total}</strong> title{data.total === 1 ? "" : "s"}
                    {profile?.isKids ? " · Kids filter on" : ""}
                  </>
                ) : (
                  ""
                )}
              </span>
            </div>
            <div className="ssa-inline">
              <label className="ssa-label" htmlFor="browse-sort">
                Sort
              </label>
              <select
                id="browse-sort"
                className="ssa-select"
                style={{ width: "auto" }}
                value={params.sort}
                onChange={(event) => apply({ sort: event.target.value === "popular" ? null : event.target.value })}
              >
                {SORTS.map((sort) => (
                  <option key={sort.value} value={sort.value}>
                    {sort.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {error ? (
            <EmptyState
              title="Could not load titles"
              body={error}
              action={
                <button type="button" className="ssa-btn ssa-btn--primary" onClick={() => router.refresh()}>
                  Try again
                </button>
              }
            />
          ) : loading ? (
            <div className="ssa-grid ssa-grid--cards" aria-busy="true" aria-label="Loading titles">
              {Array.from({ length: 12 }).map((_, index) => (
                <Skeleton key={index} className="ssa-skeleton--poster" />
              ))}
            </div>
          ) : !data || data.items.length === 0 ? (
            <EmptyState
              icon={<SearchIcon size={36} />}
              title="No titles match those filters"
              body="Loosen a filter or two, or try a different search."
              action={
                <Link href="/browse" className="ssa-btn ssa-btn--primary">
                  Reset browse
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
                <nav className="ssa-pagination" aria-label="Pagination">
                  <button
                    type="button"
                    className="ssa-pagination__page"
                    disabled={params.page <= 1}
                    onClick={() => apply({ page: params.page - 1 <= 1 ? null : params.page - 1 })}
                  >
                    ← Prev
                  </button>
                  {pages.map((entry, index) => {
                    const previous = pages[index - 1];
                    const gap = previous !== undefined && entry - previous > 1;
                    return (
                      <span key={entry} className="ssa-inline" style={{ gap: 8 }}>
                        {gap ? <span className="ssa-hint">…</span> : null}
                        <button
                          type="button"
                          className={`ssa-pagination__page ${entry === params.page ? "is-active" : ""}`}
                          aria-current={entry === params.page ? "page" : undefined}
                          onClick={() => apply({ page: entry === 1 ? null : entry })}
                        >
                          {entry}
                        </button>
                      </span>
                    );
                  })}
                  <button
                    type="button"
                    className="ssa-pagination__page"
                    disabled={params.page >= data.totalPages}
                    onClick={() => apply({ page: params.page + 1 })}
                  >
                    Next →
                  </button>
                </nav>
              ) : null}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
