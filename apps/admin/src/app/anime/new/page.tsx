"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useToast } from "@ssa/ui";
import type { AiringStatus, AudioMode, SeasonName } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { slugify } from "@/lib/format";

const SEASONS: SeasonName[] = ["WINTER", "SPRING", "SUMMER", "FALL"];
const STATUSES: AiringStatus[] = ["AIRING", "FINISHED", "UPCOMING"];

export default function NewAnimePage() {
  const router = useRouter();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [synopsis, setSynopsis] = useState("");
  const [poster, setPoster] = useState("/demo-art/neon-skyline/poster.svg");
  const [banner, setBanner] = useState("/demo-art/neon-skyline/banner.svg");
  const [year, setYear] = useState(new Date().getFullYear());
  const [season, setSeason] = useState<SeasonName>("WINTER");
  const [status, setStatus] = useState<AiringStatus>("FINISHED");
  const [ageRating, setAgeRating] = useState("PG-13");
  const [audioModes, setAudioModes] = useState<AudioMode[]>(["SUB"]);
  const [genres, setGenres] = useState("");
  const [studioName, setStudioName] = useState("SSA Originals");
  const [popularity, setPopularity] = useState(0);
  const [ratingAvg, setRatingAvg] = useState(8);
  const [altTitles, setAltTitles] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectiveSlug = slugTouched ? slug : slugify(title || "new-title");

  const toggleAudio = (mode: AudioMode) => {
    setAudioModes((current) => (current.includes(mode) ? current.filter((entry) => entry !== mode) : [...current, mode]));
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const cleanSlug = slugify(effectiveSlug);
    if (!cleanSlug) {
      setError("Slug must contain letters or numbers.");
      return;
    }
    if (!title.trim() || !synopsis.trim()) {
      setError("Title and synopsis are required.");
      return;
    }
    if (audioModes.length === 0) {
      setError("Pick at least one audio mode.");
      return;
    }
    setBusy(true);
    try {
      const { anime } = await api.adminCreateAnime({
        slug: cleanSlug,
        title: title.trim(),
        altTitles: altTitles
          .split(/[\n,]/)
          .map((entry) => entry.trim())
          .filter(Boolean),
        synopsis: synopsis.trim(),
        poster: poster.trim(),
        banner: banner.trim(),
        year,
        season,
        status,
        ratingAvg,
        ageRating: ageRating.trim() || "PG-13",
        audioModes,
        popularity,
        studioName: studioName.trim() || undefined,
        genres: genres
          .split(",")
          .map((entry) => entry.trim())
          .filter(Boolean)
      });
      toast.success("Title created — add seasons and episodes next");
      router.replace(`/anime/${anime.id}`);
    } catch (cause) {
      setError((cause as Error).message || "Could not create the title");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="adm-col" style={{ gap: 18 }}>
      <div className="adm-row">
        <Link href="/anime" className="adm-btn adm-btn--ghost adm-btn--sm">
          ← Catalog
        </Link>
      </div>

      <form className="adm-panel" onSubmit={submit} noValidate>
        <div className="adm-panel__head">
          <h2>New title</h2>
        </div>
        <div className="adm-panel__body adm-col" style={{ gap: 16 }}>
          <div className="adm-fields">
            <div className="adm-field">
              <label htmlFor="new-title">Title</label>
              <input id="new-title" className="adm-input" required value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Neon Skyline" />
            </div>
            <div className="adm-field">
              <label htmlFor="new-slug">Slug</label>
              <input
                id="new-slug"
                className="adm-input adm-mono"
                value={effectiveSlug}
                onChange={(event) => {
                  setSlugTouched(true);
                  setSlug(slugify(event.target.value));
                }}
              />
              <small>Used in URLs: /series/{effectiveSlug || "…"}</small>
            </div>
            <div className="adm-field span-2">
              <label htmlFor="new-synopsis">Synopsis</label>
              <textarea id="new-synopsis" className="adm-textarea" required value={synopsis} onChange={(event) => setSynopsis(event.target.value)} />
            </div>
            <div className="adm-field">
              <label htmlFor="new-poster">Poster URL</label>
              <input id="new-poster" className="adm-input" value={poster} onChange={(event) => setPoster(event.target.value)} />
            </div>
            <div className="adm-field">
              <label htmlFor="new-banner">Banner URL</label>
              <input id="new-banner" className="adm-input" value={banner} onChange={(event) => setBanner(event.target.value)} />
            </div>
            <div className="adm-field">
              <label htmlFor="new-year">Year</label>
              <input id="new-year" className="adm-input" type="number" min={1917} max={2100} value={year} onChange={(event) => setYear(Number(event.target.value))} />
            </div>
            <div className="adm-field">
              <label htmlFor="new-season">Season</label>
              <select id="new-season" className="adm-select" value={season} onChange={(event) => setSeason(event.target.value as SeasonName)}>
                {SEASONS.map((entry) => (
                  <option key={entry} value={entry}>
                    {entry}
                  </option>
                ))}
              </select>
            </div>
            <div className="adm-field">
              <label htmlFor="new-status">Airing status</label>
              <select id="new-status" className="adm-select" value={status} onChange={(event) => setStatus(event.target.value as AiringStatus)}>
                {STATUSES.map((entry) => (
                  <option key={entry} value={entry}>
                    {entry}
                  </option>
                ))}
              </select>
            </div>
            <div className="adm-field">
              <label htmlFor="new-age">Age rating</label>
              <input id="new-age" className="adm-input" value={ageRating} onChange={(event) => setAgeRating(event.target.value)} placeholder="PG-13" />
            </div>
            <div className="adm-field">
              <span className="adm-field__label">Audio</span>
              <div className="adm-row">
                {(["SUB", "DUB"] as const).map((mode) => (
                  <label key={mode} className="adm-row" style={{ gap: 6, cursor: "pointer" }}>
                    <input type="checkbox" checked={audioModes.includes(mode)} onChange={() => toggleAudio(mode)} />
                    {mode === "SUB" ? "Original + subtitles" : "English dub"}
                  </label>
                ))}
              </div>
            </div>
            <div className="adm-field">
              <label htmlFor="new-genres">Genres (comma separated)</label>
              <input id="new-genres" className="adm-input" value={genres} onChange={(event) => setGenres(event.target.value)} placeholder="Action, Sci-Fi, Drama" />
            </div>
            <div className="adm-field">
              <label htmlFor="new-studio">Studio</label>
              <input id="new-studio" className="adm-input" value={studioName} onChange={(event) => setStudioName(event.target.value)} />
            </div>
            <div className="adm-field">
              <label htmlFor="new-pop">Popularity</label>
              <input id="new-pop" className="adm-input" type="number" min={0} value={popularity} onChange={(event) => setPopularity(Math.max(0, Number(event.target.value) || 0))} />
            </div>
            <div className="adm-field">
              <label htmlFor="new-rating">Rating (0–10)</label>
              <input id="new-rating" className="adm-input" type="number" min={0} max={10} step={0.1} value={ratingAvg} onChange={(event) => setRatingAvg(Number(event.target.value))} />
            </div>
            <div className="adm-field span-2">
              <label htmlFor="new-alt">Alternate titles (comma or newline separated)</label>
              <textarea id="new-alt" className="adm-textarea" style={{ minHeight: 64 }} value={altTitles} onChange={(event) => setAltTitles(event.target.value)} />
            </div>
          </div>

          {error ? (
            <p className="adm-error" role="alert">
              {error}
            </p>
          ) : null}

          <div className="adm-row">
            <button type="submit" className="adm-btn adm-btn--primary" disabled={busy}>
              {busy ? "Creating…" : "Create title"}
            </button>
            <Link href="/anime" className="adm-btn adm-btn--ghost">
              Cancel
            </Link>
          </div>
        </div>
      </form>
    </div>
  );
}
