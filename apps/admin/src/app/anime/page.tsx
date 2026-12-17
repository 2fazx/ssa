"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { AnimeCardDTO } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { formatNumber } from "@/lib/format";

const PER_PAGE = 20;

export default function AnimeListPage() {
  const [items, setItems] = useState<AnimeCardDTO[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [query, setQuery] = useState("");
  const [applied, setApplied] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(() => {
    setError(null);
    api
      .adminAnime({ q: applied || undefined, page, perPage: PER_PAGE })
      .then((response) => {
        setItems(response.items);
        setTotal(response.total);
        setTotalPages(response.totalPages);
      })
      .catch((cause) => {
        setError((cause as Error).message || "Could not load the catalog");
        setItems([]);
      });
  }, [applied, page]);

  useEffect(() => {
    load();
  }, [load]);

  const remove = async (anime: AnimeCardDTO) => {
    if (!window.confirm(`Delete "${anime.title}" and all of its seasons, episodes and progress? This cannot be undone.`)) return;
    setBusyId(anime.id);
    try {
      await api.adminDeleteAnime(anime.id);
      setItems((current) => (current ?? []).filter((entry) => entry.id !== anime.id));
      setTotal((value) => Math.max(0, value - 1));
    } catch (cause) {
      setError((cause as Error).message || "Could not delete the title");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="adm-col" style={{ gap: 18 }}>
      <div className="adm-row" style={{ justifyContent: "space-between" }}>
        <form
          className="adm-row"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            setPage(1);
            setApplied(query.trim());
          }}
        >
          <input
            className="adm-input"
            style={{ width: 280 }}
            placeholder="Search titles…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search titles"
          />
          <button type="submit" className="adm-btn adm-btn--secondary">
            Search
          </button>
          {applied ? (
            <button
              type="button"
              className="adm-btn adm-btn--ghost"
              onClick={() => {
                setQuery("");
                setApplied("");
                setPage(1);
              }}
            >
              Clear
            </button>
          ) : null}
        </form>
        <Link href="/anime/new" className="adm-btn adm-btn--primary">
          New title
        </Link>
      </div>

      {error ? (
        <p className="adm-error" role="alert">
          {error}
        </p>
      ) : null}

      <section className="adm-panel">
        <div className="adm-panel__head">
          <h2>Catalog</h2>
          <small>{items ? `${formatNumber(total)} title${total === 1 ? "" : "s"}` : "Loading…"}</small>
        </div>
        <div className="adm-panel__body adm-panel__body--flush">
          {items === null ? (
            <div className="adm-col" style={{ padding: 18 }}>
              {Array.from({ length: 5 }).map((_, index) => (
                <div key={index} className="adm-skeleton" style={{ height: 58 }} />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="adm-empty">
              <strong>{applied ? "No titles match that search" : "No titles yet"}</strong>
              <span>{applied ? "Try a different phrase." : "Create the first title or run the seed script."}</span>
            </div>
          ) : (
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Status</th>
                    <th>Season</th>
                    <th>Audio</th>
                    <th className="num">Rating</th>
                    <th className="num">Eps</th>
                    <th className="num">Popularity</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {items.map((anime) => (
                    <tr key={anime.id}>
                      <td>
                        <div className="adm-row" style={{ flexWrap: "nowrap" }}>
                          <img className="thumb" src={anime.poster} alt="" loading="lazy" />
                          <div>
                            <Link href={`/anime/${anime.id}`} style={{ fontWeight: 800, color: "var(--ssa-text)" }}>
                              {anime.title}
                            </Link>
                            <div className="adm-hint adm-mono">{anime.slug}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className={`adm-chip ${anime.status === "AIRING" ? "adm-chip--green" : anime.status === "UPCOMING" ? "adm-chip--gold" : ""}`}>
                          {anime.status}
                        </span>
                      </td>
                      <td>
                        {anime.season} {anime.year}
                      </td>
                      <td>
                        <div className="adm-row" style={{ gap: 4 }}>
                          {anime.audioModes.map((mode) => (
                            <span key={mode} className={`adm-chip ${mode === "DUB" ? "adm-chip--blue" : "adm-chip--orange"}`}>
                              {mode}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="num">{anime.ratingAvg.toFixed(1)}</td>
                      <td className="num">{anime.episodeCount}</td>
                      <td className="num">{formatNumber(anime.popularity)}</td>
                      <td>
                        <div className="adm-row" style={{ flexWrap: "nowrap", justifyContent: "flex-end" }}>
                          <Link href={`/anime/${anime.id}`} className="adm-btn adm-btn--secondary adm-btn--sm">
                            Edit
                          </Link>
                          <button
                            type="button"
                            className="adm-btn adm-btn--danger adm-btn--sm"
                            disabled={busyId === anime.id}
                            onClick={() => void remove(anime)}
                          >
                            {busyId === anime.id ? "Deleting…" : "Delete"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {totalPages > 1 ? (
            <div className="adm-pager">
              <button type="button" className="adm-btn adm-btn--secondary adm-btn--sm" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>
                ← Prev
              </button>
              <span>
                Page {page} of {totalPages}
              </span>
              <button type="button" className="adm-btn adm-btn--secondary adm-btn--sm" disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)}>
                Next →
              </button>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
