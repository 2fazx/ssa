"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { AnimeCardDTO } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { useUi } from "@/store/ui";

const RECENT_KEY = "ssa.recentSearches";

function readRecent(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string").slice(0, 6) : [];
  } catch {
    return [];
  }
}

export function SearchOverlay() {
  const open = useUi((state) => state.searchOpen);
  const closeSearch = useUi((state) => state.closeSearch);
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AnimeCardDTO[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  useEffect(() => {
    if (!open) return;
    setRecent(readRecent());
    setQuery("");
    setResults([]);
    setActiveIndex(-1);
    const timer = setTimeout(() => inputRef.current?.focus(), 30);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeSearch();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, closeSearch]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api
        .search({ q: trimmed, perPage: 6 })
        .then((response) => {
          if (!controller.signal.aborted) setResults(response.items);
        })
        .catch(() => {
          if (!controller.signal.aborted) setResults([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 220);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query, open]);

  if (!open) return null;

  const remember = (value: string) => {
    const next = [value, ...readRecent().filter((entry) => entry !== value)].slice(0, 6);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    setRecent(next);
  };

  const go = (target: string) => {
    remember(query.trim() || target);
    closeSearch();
    router.push(target);
  };

  const submit = () => {
    const trimmed = query.trim();
    if (activeIndex >= 0 && results[activeIndex]) {
      go(`/series/${results[activeIndex]!.slug}`);
      return;
    }
    if (trimmed) go(`/search?q=${encodeURIComponent(trimmed)}`);
  };

  return (
    <div className="ssa-search-overlay" role="dialog" aria-modal="true" aria-label="Search SSA">
      <div className="ssa-search-overlay__bar">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" strokeLinecap="round" />
        </svg>
        <input
          ref={inputRef}
          className="ssa-search-overlay__input"
          placeholder="Search anime, genres, studios"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(-1);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              submit();
            }
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActiveIndex((current) => Math.min(results.length - 1, current + 1));
            }
            if (event.key === "ArrowUp") {
              event.preventDefault();
              setActiveIndex((current) => Math.max(-1, current - 1));
            }
          }}
          aria-label="Search"
        />
        <button type="button" className="ssa-search-overlay__close" onClick={closeSearch} aria-label="Close search">
          Esc
        </button>
      </div>

      <div className="ssa-search-overlay__body">
        {query.trim().length < 2 ? (
          <div className="ssa-search-recent">
            <h2>Recent searches</h2>
            {recent.length === 0 ? (
              <p className="ssa-hint">Nothing yet. Try “space”, “magic”, or “slice of life”.</p>
            ) : (
              <div className="ssa-chip-row">
                {recent.map((entry) => (
                  <button key={entry} type="button" className="ssa-chip" onClick={() => setQuery(entry)}>
                    {entry}
                  </button>
                ))}
              </div>
            )}
            <h2 style={{ marginTop: 28 }}>Popular right now</h2>
            <div className="ssa-chip-row">
              {["Action", "Fantasy", "Romance", "Sci-Fi", "Slice of Life", "Sports"].map((genre) => (
                <button
                  key={genre}
                  type="button"
                  className="ssa-chip"
                  onClick={() => go(`/browse?genres=${encodeURIComponent(genre.toLowerCase().replace(/\s+/g, "-"))}`)}
                >
                  {genre}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="ssa-search-results" role="listbox" aria-label="Search suggestions">
            {loading && results.length === 0 ? <p className="ssa-hint">Searching…</p> : null}
            {!loading && results.length === 0 ? (
              <div className="ssa-search-empty">
                <p>No matches for “{query.trim()}”.</p>
                <button type="button" className="ssa-btn ssa-btn--secondary" onClick={submit}>
                  Search the full catalog
                </button>
              </div>
            ) : null}
            {results.map((item, index) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={activeIndex === index}
                className={`ssa-search-result ${activeIndex === index ? "is-active" : ""}`}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => go(`/series/${item.slug}`)}
              >
                <img src={item.poster} alt="" width={96} height={54} loading="lazy" />
                <span className="ssa-search-result__copy">
                  <strong>{item.title}</strong>
                  <small>
                    {item.year} · {item.genres.slice(0, 2).join(", ") || "Anime"} · {item.audioModes.join(" / ")}
                  </small>
                </span>
              </button>
            ))}
            {results.length > 0 ? (
              <button type="button" className="ssa-search-all" onClick={submit}>
                See all results for “{query.trim()}” →
              </button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
