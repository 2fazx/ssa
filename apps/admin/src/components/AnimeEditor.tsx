"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useToast } from "@ssa/ui";
import type {
  AiringStatus,
  AnimeDetailDTO,
  AudioMode,
  ChapterKind,
  EpisodeDTO,
  SeasonDTO,
  SeasonName
} from "@ssa/shared";
import { api } from "@/lib/client-api";
import { formatDate, formatDuration, slugify, timecodeToSeconds, secondsToTimecode } from "@/lib/format";

const SEASONS: SeasonName[] = ["WINTER", "SPRING", "SUMMER", "FALL"];
const STATUSES: AiringStatus[] = ["AIRING", "FINISHED", "UPCOMING"];
const CHAPTER_KINDS: ChapterKind[] = ["intro", "recap", "chapter", "credits"];

interface MetaForm {
  slug: string;
  title: string;
  altTitles: string;
  synopsis: string;
  poster: string;
  banner: string;
  year: number;
  season: SeasonName;
  status: AiringStatus;
  ratingAvg: number;
  ageRating: string;
  audioModes: AudioMode[];
  popularity: number;
  studioName: string;
  genres: string;
}

function metaFrom(anime: AnimeDetailDTO): MetaForm {
  return {
    slug: anime.slug,
    title: anime.title,
    altTitles: anime.altTitles.join(", "),
    synopsis: anime.synopsis,
    poster: anime.poster,
    banner: anime.banner,
    year: anime.year,
    season: anime.season,
    status: anime.status,
    ratingAvg: anime.ratingAvg,
    ageRating: anime.ageRating,
    audioModes: [...anime.audioModes],
    popularity: anime.popularity,
    studioName: anime.studio?.name ?? "",
    genres: anime.genres.join(", ")
  };
}

export function AnimeEditor({ animeId }: { animeId: number | null }) {
  const toast = useToast();
  const [anime, setAnime] = useState<AnimeDetailDTO | null>(null);
  const [meta, setMeta] = useState<MetaForm | null>(null);
  const [loading, setLoading] = useState(Boolean(animeId));
  const [error, setError] = useState<string | null>(null);
  const [savingMeta, setSavingMeta] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [newSeason, setNewSeason] = useState({ number: 1, title: "", synopsis: "" });
  const [seasonBusy, setSeasonBusy] = useState(false);
  const [addingEpisodeFor, setAddingEpisodeFor] = useState<number | null>(null);
  const [newEpisode, setNewEpisode] = useState({ number: 1, title: "", synopsis: "", durationSec: 1440, arc: "", isFiller: false });

  const load = useCallback(() => {
    if (!animeId) return;
    setLoading(true);
    setError(null);
    api
      .adminAnimeDetail(animeId)
      .then(({ anime: detail }) => {
        setAnime(detail);
        setMeta(metaFrom(detail));
        const nextSeasonNumber = detail.seasons.reduce((max, season) => Math.max(max, season.number), 0) + 1;
        setNewSeason({ number: nextSeasonNumber, title: "", synopsis: "" });
      })
      .catch((cause) => setError((cause as Error).message || "Could not load this title"))
      .finally(() => setLoading(false));
  }, [animeId]);

  useEffect(() => {
    load();
  }, [load]);

  if (!animeId) {
    return (
      <div className="adm-panel">
        <div className="adm-empty">
          <strong>No title selected</strong>
          <span>Pick a title from the catalog to edit it.</span>
          <Link href="/anime" className="adm-btn adm-btn--primary adm-btn--sm">
            Back to catalog
          </Link>
        </div>
      </div>
    );
  }

  if (loading && !anime) {
    return (
      <div className="adm-col" aria-busy="true">
        <div className="adm-skeleton" style={{ height: 42, width: 240 }} />
        <div className="adm-skeleton" style={{ height: 420 }} />
      </div>
    );
  }

  if (error || !anime || !meta) {
    return (
      <div className="adm-panel">
        <div className="adm-empty">
          <strong>Could not load this title</strong>
          <span>{error ?? "Unknown error"}</span>
          <div className="adm-row">
            <button type="button" className="adm-btn adm-btn--primary adm-btn--sm" onClick={load}>
              Try again
            </button>
            <Link href="/anime" className="adm-btn adm-btn--secondary adm-btn--sm">
              Back to catalog
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const setMetaField = <K extends keyof MetaForm>(key: K, value: MetaForm[K]) => {
    setMeta((current) => (current ? { ...current, [key]: value } : current));
  };

  const saveMeta = async (event: React.FormEvent) => {
    event.preventDefault();
    setMetaError(null);
    const cleanSlug = slugify(meta.slug);
    if (!cleanSlug || !meta.title.trim() || !meta.synopsis.trim()) {
      setMetaError("Slug, title and synopsis are required.");
      return;
    }
    if (meta.audioModes.length === 0) {
      setMetaError("Pick at least one audio mode.");
      return;
    }
    setSavingMeta(true);
    try {
      await api.adminUpdateAnime(anime.id, {
        slug: cleanSlug,
        title: meta.title.trim(),
        altTitles: meta.altTitles
          .split(",")
          .map((entry) => entry.trim())
          .filter(Boolean),
        synopsis: meta.synopsis.trim(),
        poster: meta.poster.trim(),
        banner: meta.banner.trim(),
        year: meta.year,
        season: meta.season,
        status: meta.status,
        ratingAvg: meta.ratingAvg,
        ageRating: meta.ageRating.trim() || "PG-13",
        audioModes: meta.audioModes,
        popularity: meta.popularity,
        studioName: meta.studioName.trim() || undefined,
        genres: meta.genres
          .split(",")
          .map((entry) => entry.trim())
          .filter(Boolean)
      });
      toast.success("Title saved");
      load();
    } catch (cause) {
      setMetaError((cause as Error).message || "Could not save the title");
    } finally {
      setSavingMeta(false);
    }
  };

  const toggleAudio = (mode: AudioMode) => {
    setMetaField(
      "audioModes",
      meta.audioModes.includes(mode) ? meta.audioModes.filter((entry) => entry !== mode) : [...meta.audioModes, mode]
    );
  };

  const createSeason = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!newSeason.title.trim()) {
      toast.error("Give the season a title");
      return;
    }
    setSeasonBusy(true);
    try {
      await api.adminCreateSeason(anime.id, {
        number: newSeason.number,
        title: newSeason.title.trim(),
        synopsis: newSeason.synopsis.trim() || null
      });
      toast.success("Season added");
      setNewSeason({ number: newSeason.number + 1, title: "", synopsis: "" });
      load();
    } catch (cause) {
      toast.error((cause as Error).message || "Could not add the season");
    } finally {
      setSeasonBusy(false);
    }
  };

  const addEpisode = async (event: React.FormEvent, season: SeasonDTO) => {
    event.preventDefault();
    if (!newEpisode.title.trim()) {
      toast.error("Give the episode a title");
      return;
    }
    try {
      await api.adminCreateEpisode(anime.id, {
        seasonId: season.id,
        number: newEpisode.number,
        title: newEpisode.title.trim(),
        synopsis: newEpisode.synopsis.trim(),
        durationSec: newEpisode.durationSec,
        arc: newEpisode.arc.trim() || null,
        isFiller: newEpisode.isFiller,
        audioMode: "SUB"
      });
      toast.success(`Episode ${newEpisode.number} added`);
      setAddingEpisodeFor(null);
      setNewEpisode({ number: newEpisode.number + 1, title: "", synopsis: "", durationSec: 1440, arc: "", isFiller: false });
      load();
    } catch (cause) {
      toast.error((cause as Error).message || "Could not add the episode");
    }
  };

  const updateEpisodeInState = (episodeId: number, updater: (episode: EpisodeDTO) => EpisodeDTO) => {
    setAnime((current) =>
      current
        ? {
            ...current,
            seasons: current.seasons.map((season) => ({
              ...season,
              episodes: season.episodes.map((episode) => (episode.id === episodeId ? updater(episode) : episode))
            }))
          }
        : current
    );
  };

  const removeEpisodeFromState = (episodeId: number) => {
    setAnime((current) =>
      current
        ? {
            ...current,
            episodeCount: Math.max(0, current.episodeCount - 1),
            seasons: current.seasons.map((season) => ({
              ...season,
              episodes: season.episodes.filter((episode) => episode.id !== episodeId)
            }))
          }
        : current
    );
  };

  const deleteEpisode = async (episode: EpisodeDTO) => {
    if (!window.confirm(`Delete episode ${episode.number} "${episode.title}"?`)) return;
    try {
      await api.adminDeleteEpisode(episode.id);
      removeEpisodeFromState(episode.id);
      toast.toast("Episode deleted");
    } catch (cause) {
      toast.error((cause as Error).message || "Could not delete the episode");
    }
  };

  const sortedSeasons = [...anime.seasons].sort((a, b) => a.number - b.number);

  return (
    <div className="adm-col" style={{ gap: 20 }}>
      <div className="adm-row" style={{ justifyContent: "space-between" }}>
        <div className="adm-row">
          <Link href="/anime" className="adm-btn adm-btn--ghost adm-btn--sm">
            ← Catalog
          </Link>
          <img className="thumb" style={{ width: 34, height: 48 }} src={anime.poster} alt="" />
          <div>
            <h2 style={{ fontSize: 20 }}>{anime.title}</h2>
            <div className="adm-hint adm-mono">
              #{anime.id} · /series/{anime.slug} · {anime.episodeCount} episodes
            </div>
          </div>
        </div>
        <a href={`/series/${anime.slug}`} target="_blank" rel="noreferrer" className="adm-btn adm-btn--secondary adm-btn--sm">
          View on site ↗
        </a>
      </div>

      <form className="adm-panel" onSubmit={saveMeta} noValidate>
        <div className="adm-panel__head">
          <h2>Details</h2>
          <span className="adm-panel__spacer" />
          <button type="submit" className="adm-btn adm-btn--primary adm-btn--sm" disabled={savingMeta}>
            {savingMeta ? "Saving…" : "Save details"}
          </button>
        </div>
        <div className="adm-panel__body adm-col" style={{ gap: 14 }}>
          <div className="adm-fields">
            <div className="adm-field">
              <label htmlFor="meta-title">Title</label>
              <input id="meta-title" className="adm-input" value={meta.title} onChange={(event) => setMetaField("title", event.target.value)} />
            </div>
            <div className="adm-field">
              <label htmlFor="meta-slug">Slug</label>
              <input id="meta-slug" className="adm-input adm-mono" value={meta.slug} onChange={(event) => setMetaField("slug", event.target.value)} />
            </div>
            <div className="adm-field span-2">
              <label htmlFor="meta-synopsis">Synopsis</label>
              <textarea id="meta-synopsis" className="adm-textarea" value={meta.synopsis} onChange={(event) => setMetaField("synopsis", event.target.value)} />
            </div>
            <div className="adm-field">
              <label htmlFor="meta-poster">Poster URL</label>
              <input id="meta-poster" className="adm-input" value={meta.poster} onChange={(event) => setMetaField("poster", event.target.value)} />
            </div>
            <div className="adm-field">
              <label htmlFor="meta-banner">Banner URL</label>
              <input id="meta-banner" className="adm-input" value={meta.banner} onChange={(event) => setMetaField("banner", event.target.value)} />
            </div>
            <div className="adm-field">
              <label htmlFor="meta-year">Year</label>
              <input id="meta-year" className="adm-input" type="number" value={meta.year} onChange={(event) => setMetaField("year", Number(event.target.value) || meta.year)} />
            </div>
            <div className="adm-field">
              <label htmlFor="meta-season">Season</label>
              <select id="meta-season" className="adm-select" value={meta.season} onChange={(event) => setMetaField("season", event.target.value as SeasonName)}>
                {SEASONS.map((entry) => (
                  <option key={entry} value={entry}>
                    {entry}
                  </option>
                ))}
              </select>
            </div>
            <div className="adm-field">
              <label htmlFor="meta-status">Status</label>
              <select id="meta-status" className="adm-select" value={meta.status} onChange={(event) => setMetaField("status", event.target.value as AiringStatus)}>
                {STATUSES.map((entry) => (
                  <option key={entry} value={entry}>
                    {entry}
                  </option>
                ))}
              </select>
            </div>
            <div className="adm-field">
              <label htmlFor="meta-age">Age rating</label>
              <input id="meta-age" className="adm-input" value={meta.ageRating} onChange={(event) => setMetaField("ageRating", event.target.value)} />
            </div>
            <div className="adm-field">
              <span className="adm-field__label">Audio</span>
              <div className="adm-row" style={{ minHeight: 36 }}>
                {(["SUB", "DUB"] as const).map((mode) => (
                  <label key={mode} className="adm-row" style={{ gap: 6, cursor: "pointer" }}>
                    <input type="checkbox" checked={meta.audioModes.includes(mode)} onChange={() => toggleAudio(mode)} />
                    {mode}
                  </label>
                ))}
              </div>
            </div>
            <div className="adm-field">
              <label htmlFor="meta-rating">Rating (0–10)</label>
              <input id="meta-rating" className="adm-input" type="number" min={0} max={10} step={0.1} value={meta.ratingAvg} onChange={(event) => setMetaField("ratingAvg", Number(event.target.value) || 0)} />
            </div>
            <div className="adm-field">
              <label htmlFor="meta-pop">Popularity</label>
              <input id="meta-pop" className="adm-input" type="number" min={0} value={meta.popularity} onChange={(event) => setMetaField("popularity", Math.max(0, Number(event.target.value) || 0))} />
            </div>
            <div className="adm-field">
              <label htmlFor="meta-studio">Studio</label>
              <input id="meta-studio" className="adm-input" value={meta.studioName} onChange={(event) => setMetaField("studioName", event.target.value)} />
            </div>
            <div className="adm-field">
              <label htmlFor="meta-genres">Genres (comma separated)</label>
              <input id="meta-genres" className="adm-input" value={meta.genres} onChange={(event) => setMetaField("genres", event.target.value)} />
            </div>
            <div className="adm-field span-2">
              <label htmlFor="meta-alt">Alternate titles (comma separated)</label>
              <input id="meta-alt" className="adm-input" value={meta.altTitles} onChange={(event) => setMetaField("altTitles", event.target.value)} />
            </div>
          </div>
          {metaError ? (
            <p className="adm-error" role="alert">
              {metaError}
            </p>
          ) : null}
        </div>
      </form>

      <section className="adm-panel">
        <div className="adm-panel__head">
          <h2>Seasons &amp; episodes</h2>
          <small>
            {sortedSeasons.length} season{sortedSeasons.length === 1 ? "" : "s"} · {anime.episodeCount} episodes
          </small>
        </div>
        <div className="adm-panel__body adm-col" style={{ gap: 18 }}>
          {sortedSeasons.length === 0 ? (
            <p className="adm-hint">No seasons yet. Add the first one below.</p>
          ) : (
            sortedSeasons.map((season) => (
              <div key={season.id} className="adm-col" style={{ gap: 10 }}>
                <div className="adm-row" style={{ justifyContent: "space-between", borderBottom: "1px solid var(--ssa-border)", paddingBottom: 8 }}>
                  <div>
                    <strong style={{ fontSize: 15 }}>
                      Season {season.number}: {season.title}
                    </strong>
                    <div className="adm-hint">
                      {season.episodes.length} episodes{season.synopsis ? ` · ${season.synopsis}` : ""}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="adm-btn adm-btn--secondary adm-btn--sm"
                    onClick={() => {
                      setAddingEpisodeFor(addingEpisodeFor === season.id ? null : season.id);
                      const nextNumber = season.episodes.reduce((max, episode) => Math.max(max, episode.number), 0) + 1;
                      setNewEpisode({ number: nextNumber, title: "", synopsis: "", durationSec: 1440, arc: "", isFiller: false });
                    }}
                  >
                    {addingEpisodeFor === season.id ? "Close" : "Add episode"}
                  </button>
                </div>

                {addingEpisodeFor === season.id ? (
                  <form className="adm-banner" style={{ display: "grid", gap: 10, padding: 12, borderRadius: 8, background: "#1b1d22", border: "1px solid var(--ssa-border)" }} onSubmit={(event) => void addEpisode(event, season)}>
                    <div className="adm-fields" style={{ gap: 10 }}>
                      <div className="adm-field">
                        <label htmlFor={`ep-num-${season.id}`}>Number</label>
                        <input id={`ep-num-${season.id}`} className="adm-input" type="number" min={0} value={newEpisode.number} onChange={(event) => setNewEpisode({ ...newEpisode, number: Number(event.target.value) || 0 })} />
                      </div>
                      <div className="adm-field">
                        <label htmlFor={`ep-title-${season.id}`}>Title</label>
                        <input id={`ep-title-${season.id}`} className="adm-input" value={newEpisode.title} onChange={(event) => setNewEpisode({ ...newEpisode, title: event.target.value })} />
                      </div>
                      <div className="adm-field span-2">
                        <label htmlFor={`ep-syn-${season.id}`}>Synopsis</label>
                        <textarea id={`ep-syn-${season.id}`} className="adm-textarea" style={{ minHeight: 60 }} value={newEpisode.synopsis} onChange={(event) => setNewEpisode({ ...newEpisode, synopsis: event.target.value })} />
                      </div>
                      <div className="adm-field">
                        <label htmlFor={`ep-dur-${season.id}`}>Duration (seconds)</label>
                        <input id={`ep-dur-${season.id}`} className="adm-input" type="number" min={0} value={newEpisode.durationSec} onChange={(event) => setNewEpisode({ ...newEpisode, durationSec: Number(event.target.value) || 0 })} />
                      </div>
                      <div className="adm-field">
                        <label htmlFor={`ep-arc-${season.id}`}>Arc (optional)</label>
                        <input id={`ep-arc-${season.id}`} className="adm-input" value={newEpisode.arc} onChange={(event) => setNewEpisode({ ...newEpisode, arc: event.target.value })} />
                      </div>
                    </div>
                    <label className="adm-row" style={{ gap: 6, cursor: "pointer", fontSize: 13 }}>
                      <input type="checkbox" checked={newEpisode.isFiller} onChange={(event) => setNewEpisode({ ...newEpisode, isFiller: event.target.checked })} />
                      Filler episode
                    </label>
                    <div className="adm-row">
                      <button type="submit" className="adm-btn adm-btn--primary adm-btn--sm">
                        Add episode
                      </button>
                      <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => setAddingEpisodeFor(null)}>
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : null}

                {season.episodes.length === 0 ? (
                  <p className="adm-hint">No episodes in this season yet.</p>
                ) : (
                  <div className="adm-col" style={{ gap: 8 }}>
                    {season.episodes.map((episode) => (
                      <EpisodeRow
                        key={episode.id}
                        episode={episode}
                        seasonId={season.id}
                        onSaved={(updated) => updateEpisodeInState(updated.id, () => ({ ...updated, variants: episode.variants }))}
                        onDeleted={() => void deleteEpisode(episode)}
                      />
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      <form className="adm-panel" onSubmit={(event) => void createSeason(event)}>
        <div className="adm-panel__head">
          <h2>Add season</h2>
        </div>
        <div className="adm-panel__body">
          <div className="adm-fields">
            <div className="adm-field">
              <label htmlFor="season-num">Number</label>
              <input id="season-num" className="adm-input" type="number" min={1} value={newSeason.number} onChange={(event) => setNewSeason({ ...newSeason, number: Math.max(1, Number(event.target.value) || 1) })} />
            </div>
            <div className="adm-field">
              <label htmlFor="season-title">Title</label>
              <input id="season-title" className="adm-input" value={newSeason.title} onChange={(event) => setNewSeason({ ...newSeason, title: event.target.value })} placeholder="Season 1" />
            </div>
            <div className="adm-field span-2">
              <label htmlFor="season-syn">Synopsis (optional)</label>
              <textarea id="season-syn" className="adm-textarea" style={{ minHeight: 60 }} value={newSeason.synopsis} onChange={(event) => setNewSeason({ ...newSeason, synopsis: event.target.value })} />
            </div>
          </div>
          <button type="submit" className="adm-btn adm-btn--primary adm-btn--sm" disabled={seasonBusy} style={{ marginTop: 12 }}>
            {seasonBusy ? "Adding…" : "Add season"}
          </button>
        </div>
      </form>
    </div>
  );
}

interface ChapterRow {
  kind: ChapterKind;
  title: string;
  start: string;
  end: string;
}

function EpisodeRow({
  episode,
  seasonId,
  onSaved,
  onDeleted
}: {
  episode: EpisodeDTO;
  seasonId: number;
  onSaved: (episode: EpisodeDTO) => void;
  onDeleted: () => void;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(episode.title);
  const [number, setNumber] = useState(episode.number);
  const [synopsis, setSynopsis] = useState(episode.synopsis);
  const [durationSec, setDurationSec] = useState(episode.durationSec);
  const [thumb, setThumb] = useState(episode.thumb ?? "");
  const [airDate, setAirDate] = useState(episode.airDate ? episode.airDate.slice(0, 10) : "");
  const [arc, setArc] = useState(episode.arc ?? "");
  const [isFiller, setIsFiller] = useState(episode.isFiller);
  const [audioMode, setAudioMode] = useState<AudioMode>(episode.audioMode);
  const [chapters, setChapters] = useState<ChapterRow[]>(() =>
    episode.chapters.map((chapter) => ({
      kind: chapter.kind === "intro" || chapter.kind === "recap" || chapter.kind === "credits" ? chapter.kind : "chapter",
      title: chapter.title,
      start: secondsToTimecode(chapter.startSec),
      end: chapter.endSec != null ? secondsToTimecode(chapter.endSec) : ""
    }))
  );
  const [saving, setSaving] = useState(false);
  const [savingChapters, setSavingChapters] = useState(false);
  const [mediaMode, setMediaMode] = useState<AudioMode>("SUB");
  const [mediaSource, setMediaSource] = useState<"url" | "key">("key");
  const [mediaValue, setMediaValue] = useState(`media/uploads/${episode.id}-source.mp4`);
  const [mediaBusy, setMediaBusy] = useState(false);

  const save = async () => {
    if (!title.trim()) {
      toast.error("Episode title cannot be empty");
      return;
    }
    setSaving(true);
    try {
      const { episode: updated } = await api.adminUpdateEpisode(episode.id, {
        seasonId,
        number,
        title: title.trim(),
        synopsis: synopsis.trim(),
        durationSec: Math.max(0, durationSec),
        thumb: thumb.trim() || null,
        airDate: airDate ? new Date(`${airDate}T12:00:00.000Z`).toISOString() : null,
        arc: arc.trim() || null,
        isFiller,
        audioMode
      });
      onSaved({ ...updated, variants: episode.variants });
      toast.success(`Episode ${updated.number} saved`);
    } catch (cause) {
      toast.error((cause as Error).message || "Could not save the episode");
    } finally {
      setSaving(false);
    }
  };

  const saveChapters = async () => {
    const parsed: { kind: ChapterKind; title: string; startSec: number; endSec: number | null }[] = [];
    for (const row of chapters) {
      if (!row.title.trim()) {
        toast.error("Every chapter needs a title");
        return;
      }
      const startSec = timecodeToSeconds(row.start);
      if (startSec === null) {
        toast.error(`Invalid start time "${row.start}" — use m:ss or h:mm:ss`);
        return;
      }
      let endSec: number | null = null;
      if (row.end.trim()) {
        endSec = timecodeToSeconds(row.end);
        if (endSec === null) {
          toast.error(`Invalid end time "${row.end}"`);
          return;
        }
        if (endSec <= startSec) {
          toast.error("Chapter end must be after its start");
          return;
        }
      }
      parsed.push({ kind: row.kind, title: row.title.trim(), startSec, endSec });
    }
    parsed.sort((a, b) => a.startSec - b.startSec);
    setSavingChapters(true);
    try {
      await api.adminReplaceChapters(episode.id, parsed.map((row) => ({ ...row, endSec: row.endSec ?? undefined })));
      onSaved({
        ...episode,
        chapters: parsed.map((row) => ({ kind: row.kind, title: row.title, startSec: row.startSec, endSec: row.endSec }))
      });
      toast.success("Chapters saved");
    } catch (cause) {
      toast.error((cause as Error).message || "Could not save chapters");
    } finally {
      setSavingChapters(false);
    }
  };

  const queueMedia = async (event: React.FormEvent) => {
    event.preventDefault();
    const value = mediaValue.trim();
    if (!value) {
      toast.error(mediaSource === "url" ? "Paste a source URL" : "Enter a storage key");
      return;
    }
    if (mediaSource === "url" && !/^https?:\/\//i.test(value)) {
      toast.error("Source URL must start with http:// or https://");
      return;
    }
    setMediaBusy(true);
    try {
      const { jobId } = await api.adminQueueMedia(episode.id, {
        providerId: "owned-media",
        audioMode: mediaMode,
        ...(mediaSource === "url" ? { sourceUrl: value } : { storageKey: value })
      });
      toast.success(`Transcode queued (${jobId.slice(0, 8)}…)`);
    } catch (cause) {
      toast.error((cause as Error).message || "Could not queue the media");
    } finally {
      setMediaBusy(false);
    }
  };

  const addChapter = (kind: ChapterKind) => {
    const last = chapters[chapters.length - 1];
    const start = last ? last.end || last.start : "0:00";
    setChapters((current) => [...current, { kind, title: kind === "intro" ? "Intro" : kind === "recap" ? "Recap" : kind === "credits" ? "Credits" : "Chapter", start, end: "" }]);
  };

  return (
    <div className="adm-episode">
      <div className="adm-episode__head">
        <span className="adm-episode__num">{episode.number}</span>
        <img className="thumb" style={{ width: 40, height: 24, objectFit: "cover", borderRadius: 4, background: "#15161a" }} src={thumb || episode.thumb || ""} alt="" />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="adm-episode__title">{episode.title}</div>
          <div className="adm-episode__meta">
            {formatDuration(episode.durationSec)}
            {episode.arc ? ` · ${episode.arc}` : ""}
            {episode.isFiller ? " · Filler" : ""}
            {episode.airDate ? ` · ${formatDate(episode.airDate)}` : ""}
            {episode.variants && episode.variants.length > 0 ? ` · ${episode.variants.length} variant${episode.variants.length === 1 ? "" : "s"}` : " · No media"}
          </div>
        </div>
        <div className="adm-row" style={{ gap: 4 }}>
          {episode.isFiller ? <span className="adm-chip adm-chip--gold">Filler</span> : null}
          <span className="adm-chip adm-chip--orange">{episode.audioMode}</span>
        </div>
        <button type="button" className="adm-btn adm-btn--secondary adm-btn--sm" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
          {open ? "Close" : "Edit"}
        </button>
      </div>

      {open ? (
        <div className="adm-episode__body">
          <div className="adm-fields" style={{ gap: 12 }}>
            <div className="adm-field">
              <label>Number</label>
              <input className="adm-input" type="number" min={0} value={number} onChange={(event) => setNumber(Number(event.target.value) || 0)} />
            </div>
            <div className="adm-field">
              <label>Title</label>
              <input className="adm-input" value={title} onChange={(event) => setTitle(event.target.value)} />
            </div>
            <div className="adm-field span-2">
              <label>Synopsis</label>
              <textarea className="adm-textarea" style={{ minHeight: 64 }} value={synopsis} onChange={(event) => setSynopsis(event.target.value)} />
            </div>
            <div className="adm-field">
              <label>Duration (seconds)</label>
              <input className="adm-input" type="number" min={0} value={durationSec} onChange={(event) => setDurationSec(Number(event.target.value) || 0)} />
            </div>
            <div className="adm-field">
              <label>Air date</label>
              <input className="adm-input" type="date" value={airDate} onChange={(event) => setAirDate(event.target.value)} />
            </div>
            <div className="adm-field">
              <label>Arc</label>
              <input className="adm-input" value={arc} onChange={(event) => setArc(event.target.value)} placeholder="Story arc" />
            </div>
            <div className="adm-field">
              <label>Audio mode</label>
              <select className="adm-select" value={audioMode} onChange={(event) => setAudioMode(event.target.value as AudioMode)}>
                <option value="SUB">SUB</option>
                <option value="DUB">DUB</option>
              </select>
            </div>
            <div className="adm-field span-2">
              <label>Thumbnail URL</label>
              <input className="adm-input" value={thumb} onChange={(event) => setThumb(event.target.value)} placeholder="/demo-art/…/thumb.svg" />
            </div>
            <label className="adm-row span-2" style={{ gap: 6, cursor: "pointer", fontSize: 13 }}>
              <input type="checkbox" checked={isFiller} onChange={(event) => setIsFiller(event.target.checked)} />
              Mark as filler (viewers can hide filler episodes on the series page)
            </label>
          </div>

          <div className="adm-row">
            <button type="button" className="adm-btn adm-btn--primary adm-btn--sm" disabled={saving} onClick={() => void save()}>
              {saving ? "Saving…" : "Save episode"}
            </button>
            <button type="button" className="adm-btn adm-btn--danger adm-btn--sm" onClick={onDeleted}>
              Delete episode
            </button>
          </div>

          {episode.variants && episode.variants.length > 0 ? (
            <div className="adm-col" style={{ gap: 6 }}>
              <span className="adm-field__label">Stream variants</span>
              {episode.variants.map((variant) => (
                <div key={variant.id} className="adm-variant-row">
                  <span className={`adm-chip ${variant.status === "READY" ? "adm-chip--green" : variant.status === "FAILED" ? "adm-chip--red" : "adm-chip--gold"}`}>{variant.status}</span>
                  <span className="adm-chip adm-chip--orange">{variant.quality}</span>
                  <span className="adm-mono">{variant.providerId}</span>
                  <span className="adm-hint" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 360 }}>
                    {variant.hlsPath}
                  </span>
                </div>
              ))}
            </div>
          ) : null}

          <div className="adm-col" style={{ gap: 8 }}>
            <span className="adm-field__label">Chapters &amp; markers</span>
            {chapters.length === 0 ? <p className="adm-hint">No chapters yet. Add an intro, recap, credits or named chapter.</p> : null}
            {chapters.map((row, index) => (
              <div key={index} className="adm-chapter-row">
                <select className="adm-select" value={row.kind} onChange={(event) => setChapters((current) => current.map((entry, i) => (i === index ? { ...entry, kind: event.target.value as ChapterKind } : entry)))} aria-label="Chapter kind">
                  {CHAPTER_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {kind}
                    </option>
                  ))}
                </select>
                <input className="adm-input" value={row.title} placeholder="Title" onChange={(event) => setChapters((current) => current.map((entry, i) => (i === index ? { ...entry, title: event.target.value } : entry)))} aria-label="Chapter title" />
                <input className="adm-input adm-mono" value={row.start} placeholder="0:00" onChange={(event) => setChapters((current) => current.map((entry, i) => (i === index ? { ...entry, start: event.target.value } : entry)))} aria-label="Start time" />
                <input className="adm-input adm-mono" value={row.end} placeholder="end" onChange={(event) => setChapters((current) => current.map((entry, i) => (i === index ? { ...entry, end: event.target.value } : entry)))} aria-label="End time" />
                <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" aria-label="Remove chapter" onClick={() => setChapters((current) => current.filter((_, i) => i !== index))}>
                  ×
                </button>
              </div>
            ))}
            <div className="adm-row">
              {CHAPTER_KINDS.map((kind) => (
                <button key={kind} type="button" className="adm-btn adm-btn--secondary adm-btn--sm" onClick={() => addChapter(kind)}>
                  + {kind}
                </button>
              ))}
              <span className="adm-panel__spacer" />
              <button type="button" className="adm-btn adm-btn--primary adm-btn--sm" disabled={savingChapters} onClick={() => void saveChapters()}>
                {savingChapters ? "Saving…" : "Save chapters"}
              </button>
            </div>
          </div>

          <form className="adm-col" style={{ gap: 8 }} onSubmit={(event) => void queueMedia(event)}>
            <span className="adm-field__label">Attach media for transcoding</span>
            <div className="adm-fields" style={{ gap: 8 }}>
              <div className="adm-field">
                <label>Source</label>
                <select className="adm-select" value={mediaSource} onChange={(event) => setMediaSource(event.target.value as "url" | "key")}>
                  <option value="key">S3 storage key (uploaded via presign)</option>
                  <option value="url">Direct source URL</option>
                </select>
              </div>
              <div className="adm-field">
                <label>Audio track</label>
                <select className="adm-select" value={mediaMode} onChange={(event) => setMediaMode(event.target.value as AudioMode)}>
                  <option value="SUB">SUB</option>
                  <option value="DUB">DUB</option>
                </select>
              </div>
              <div className="adm-field span-2">
                <label>{mediaSource === "url" ? "Source URL" : "Storage key"}</label>
                <input className="adm-input adm-mono" value={mediaValue} onChange={(event) => setMediaValue(event.target.value)} />
              </div>
            </div>
            <div className="adm-row">
              <button type="submit" className="adm-btn adm-btn--secondary adm-btn--sm" disabled={mediaBusy}>
                {mediaBusy ? "Queueing…" : "Queue transcode (FFmpeg → HLS)"}
              </button>
              <a href="/media" className="adm-hint" style={{ color: "var(--ssa-orange)", fontWeight: 700 }}>
                Watch the queue →
              </a>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
