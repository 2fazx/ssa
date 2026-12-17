"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useToast } from "@ssa/ui";
import type { AnimeCardDTO, AnimeDetailDTO } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { formatNumber } from "@/lib/format";

interface UploadState {
  filename: string;
  progress: number;
  phase: "idle" | "signing" | "uploading" | "done" | "error";
  key: string | null;
  publicUrl: string | null;
  error: string | null;
}

const IDLE_UPLOAD: UploadState = { filename: "", progress: 0, phase: "idle", key: null, publicUrl: null, error: null };

export default function MediaPage() {
  const toast = useToast();
  const [catalog, setCatalog] = useState<AnimeCardDTO[] | null>(null);
  const [animeId, setAnimeId] = useState<number | null>(null);
  const [detail, setDetail] = useState<AnimeDetailDTO | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "none" | "processing" | "failed">("all");
  const [upload, setUpload] = useState<UploadState>(IDLE_UPLOAD);
  const [uploadKind, setUploadKind] = useState<"media" | "artwork">("media");

  useEffect(() => {
    api
      .adminAnime({ perPage: 100, sort: "az" })
      .then((response) => {
        setCatalog(response.items);
        if (response.items.length > 0) setAnimeId(response.items[0]?.id ?? null);
      })
      .catch((cause) => setError((cause as Error).message || "Could not load the catalog"));
  }, []);

  const loadDetail = useCallback((id: number) => {
    setLoadingDetail(true);
    setError(null);
    api
      .adminAnimeDetail(id)
      .then(({ anime }) => setDetail(anime))
      .catch((cause) => {
        setError((cause as Error).message || "Could not load the title");
        setDetail(null);
      })
      .finally(() => setLoadingDetail(false));
  }, []);

  useEffect(() => {
    if (animeId !== null) loadDetail(animeId);
  }, [animeId, loadDetail]);

  const rows = useMemo(() => {
    if (!detail) return [];
    const flat: {
      episodeId: number;
      episodeNumber: number;
      seasonNumber: number;
      title: string;
      variants: NonNullable<AnimeDetailDTO["seasons"][number]["episodes"][number]["variants"]>;
    }[] = [];
    for (const season of detail.seasons) {
      for (const episode of season.episodes) {
        flat.push({
          episodeId: episode.id,
          episodeNumber: episode.number,
          seasonNumber: season.number,
          title: episode.title,
          variants: episode.variants ?? []
        });
      }
    }
    return flat.filter((row) => {
      if (filter === "all") return true;
      if (filter === "none") return row.variants.length === 0;
      if (filter === "processing") return row.variants.some((variant) => variant.status === "PROCESSING");
      return row.variants.some((variant) => variant.status === "FAILED");
    });
  }, [detail, filter]);

  const counts = useMemo(() => {
    const result = { episodes: 0, covered: 0, variants: 0, processing: 0, failed: 0 };
    if (!detail) return result;
    for (const season of detail.seasons) {
      for (const episode of season.episodes) {
        result.episodes += 1;
        const variants = episode.variants ?? [];
        if (variants.length > 0) result.covered += 1;
        result.variants += variants.length;
        result.processing += variants.filter((variant) => variant.status === "PROCESSING").length;
        result.failed += variants.filter((variant) => variant.status === "FAILED").length;
      }
    }
    return result;
  }, [detail]);

  const onFile = (file: File) => {
    setUpload({ filename: file.name, progress: 0, phase: "signing", key: null, publicUrl: null, error: null });
    api
      .adminPresign({ filename: file.name, contentType: file.type || "application/octet-stream", kind: uploadKind })
      .then(
        ({ uploadUrl, key, publicUrl }) =>
          new Promise<{ key: string; publicUrl: string }>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open("PUT", uploadUrl, true);
            xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
            xhr.upload.onprogress = (event) => {
              if (!event.lengthComputable) return;
              setUpload((current) => ({ ...current, phase: "uploading", progress: Math.round((event.loaded / event.total) * 100) }));
            };
            xhr.onload = () => {
              if (xhr.status >= 200 && xhr.status < 300) resolve({ key, publicUrl });
              else reject(new Error(`Upload failed (${xhr.status})`));
            };
            xhr.onerror = () => reject(new Error("Upload failed — check the S3/MinIO endpoint and CORS settings"));
            xhr.send(file);
          })
      )
      .then(({ key, publicUrl }) => {
        setUpload({ filename: file.name, progress: 100, phase: "done", key, publicUrl, error: null });
        toast.success("Upload complete");
      })
      .catch((cause) => {
        const message = (cause as Error).message || "Upload failed";
        setUpload({ filename: file.name, progress: 0, phase: "error", key: null, publicUrl: null, error: message });
        toast.error(message);
      });
  };

  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied`);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  return (
    <div className="adm-col" style={{ gap: 18 }}>
      <div className="adm-split">
        <section className="adm-panel">
          <div className="adm-panel__head">
            <h2>Media coverage</h2>
            <span className="adm-panel__spacer" />
            <label className="adm-hint" htmlFor="media-anime">
              Title
            </label>
            <select
              id="media-anime"
              className="adm-select"
              style={{ width: 260 }}
              value={animeId ?? ""}
              onChange={(event) => setAnimeId(Number(event.target.value) || null)}
              disabled={!catalog}
            >
              {catalog === null ? <option value="">Loading…</option> : null}
              {(catalog ?? []).map((anime) => (
                <option key={anime.id} value={anime.id}>
                  {anime.title}
                </option>
              ))}
            </select>
            <button type="button" className="adm-btn adm-btn--secondary adm-btn--sm" onClick={() => animeId !== null && loadDetail(animeId)}>
              Refresh
            </button>
          </div>
          <div className="adm-panel__body adm-col" style={{ gap: 14 }}>
            {error ? (
              <p className="adm-error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="adm-grid adm-stats">
              <div className="adm-stat">
                <span className="adm-stat__label">Episodes</span>
                <span className="adm-stat__value">{formatNumber(counts.episodes)}</span>
                <span className="adm-stat__hint">{formatNumber(counts.covered)} with at least one source</span>
              </div>
              <div className="adm-stat">
                <span className="adm-stat__label">Variants</span>
                <span className="adm-stat__value">{formatNumber(counts.variants)}</span>
                <span className="adm-stat__hint">Across all qualities and audio</span>
              </div>
              <div className={`adm-stat ${counts.processing > 0 ? "adm-stat--ok" : ""}`}>
                <span className="adm-stat__label">Processing</span>
                <span className="adm-stat__value">{formatNumber(counts.processing)}</span>
                <span className="adm-stat__hint">FFmpeg jobs in flight</span>
              </div>
              <div className={`adm-stat ${counts.failed > 0 ? "adm-stat--warn" : ""}`}>
                <span className="adm-stat__label">Failed</span>
                <span className="adm-stat__value">{formatNumber(counts.failed)}</span>
                <span className="adm-stat__hint">{counts.failed > 0 ? "Re-queue from the episode editor" : "Nothing failed"}</span>
              </div>
            </div>
          </div>
        </section>

        <section className="adm-panel">
          <div className="adm-panel__head">
            <h2>Upload to S3 / MinIO</h2>
          </div>
          <div className="adm-panel__body adm-col" style={{ gap: 12 }}>
            <p className="adm-hint">
              Files go straight to object storage using a short-lived presigned PUT. Finished media uploads are transcoded to HLS by the worker.
            </p>
            <div className="adm-field">
              <label htmlFor="upload-kind">Upload kind</label>
              <select id="upload-kind" className="adm-select" value={uploadKind} onChange={(event) => setUploadKind(event.target.value as "media" | "artwork")} disabled={upload.phase === "uploading" || upload.phase === "signing"}>
                <option value="media">Media (video source for transcoding)</option>
                <option value="artwork">Artwork (poster / banner)</option>
              </select>
            </div>
            <div className="adm-field">
              <label htmlFor="upload-file">File</label>
              <input
                id="upload-file"
                className="adm-input"
                type="file"
                accept={uploadKind === "media" ? "video/*" : "image/*"}
                disabled={upload.phase === "uploading" || upload.phase === "signing"}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) onFile(file);
                  event.target.value = "";
                }}
              />
              <small>Max 5 GB. Presigned URLs expire after 15 minutes.</small>
            </div>
            {upload.phase !== "idle" ? (
              <div className="adm-col" style={{ gap: 6 }}>
                <div className="adm-row" style={{ justifyContent: "space-between" }}>
                  <span className="adm-mono" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: 220 }}>
                    {upload.filename}
                  </span>
                  <span className="adm-hint">
                    {upload.phase === "signing" ? "Signing…" : upload.phase === "uploading" ? `${upload.progress}%` : upload.phase === "done" ? "Done" : "Failed"}
                  </span>
                </div>
                <div style={{ height: 6, borderRadius: 999, background: "#2a2d34", overflow: "hidden" }}>
                  <div style={{ height: "100%", width: `${upload.phase === "done" ? 100 : upload.progress}%`, background: upload.phase === "error" ? "var(--ssa-error)" : "var(--ssa-orange)", transition: "width 120ms linear" }} />
                </div>
                {upload.error ? (
                  <p className="adm-error" role="alert">
                    {upload.error}
                  </p>
                ) : null}
              </div>
            ) : null}
            {upload.phase === "done" && upload.key && upload.publicUrl ? (
              <div className="adm-col" style={{ gap: 8 }}>
                <div>
                  <div className="adm-field__label">Storage key (paste into an episode&apos;s media form)</div>
                  <code className="adm-code">{upload.key}</code>
                </div>
                <div>
                  <div className="adm-field__label">Public URL (for artwork fields)</div>
                  <code className="adm-code">{upload.publicUrl}</code>
                </div>
                <div className="adm-row">
                  <button type="button" className="adm-btn adm-btn--secondary adm-btn--sm" onClick={() => void copy(upload.key ?? "", "Storage key")}>
                    Copy key
                  </button>
                  <button type="button" className="adm-btn adm-btn--secondary adm-btn--sm" onClick={() => void copy(upload.publicUrl ?? "", "Public URL")}>
                    Copy URL
                  </button>
                  <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => setUpload(IDLE_UPLOAD)}>
                    Clear
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </section>
      </div>

      <section className="adm-panel">
        <div className="adm-panel__head">
          <h2>{detail ? detail.title : "Episodes"}</h2>
          <span className="adm-panel__spacer" />
          <div className="adm-row" role="tablist" aria-label="Filter episodes">
            {(
              [
                ["all", "All"],
                ["none", "No media"],
                ["processing", "Processing"],
                ["failed", "Failed"]
              ] as const
            ).map(([value, label]) => (
              <button key={value} type="button" role="tab" aria-selected={filter === value} className={`adm-btn adm-btn--sm ${filter === value ? "adm-btn--primary" : "adm-btn--secondary"}`} onClick={() => setFilter(value)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="adm-panel__body adm-panel__body--flush">
          {loadingDetail && !detail ? (
            <div className="adm-col" style={{ padding: 18 }}>
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="adm-skeleton" style={{ height: 44 }} />
              ))}
            </div>
          ) : rows.length === 0 ? (
            <div className="adm-empty">
              <strong>{detail ? "No episodes match this filter" : "Pick a title"}</strong>
              <span>{detail ? "Try another filter, or queue media from the episode editor." : "Choose a title above to inspect its media coverage."}</span>
            </div>
          ) : (
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Episode</th>
                    <th>Variants</th>
                    <th>Status</th>
                    <th>Paths</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.episodeId}>
                      <td>
                        <strong>
                          S{row.seasonNumber} · E{row.episodeNumber}
                        </strong>
                        <div className="adm-hint">{row.title}</div>
                      </td>
                      <td>
                        {row.variants.length === 0 ? (
                          <span className="adm-chip">none</span>
                        ) : (
                          <div className="adm-row" style={{ gap: 4 }}>
                            {row.variants.map((variant) => (
                              <span key={variant.id} className="adm-chip adm-chip--orange" title={`${variant.providerId} · ${variant.hlsPath}`}>
                                {variant.quality}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="adm-row" style={{ gap: 4 }}>
                          {row.variants.length === 0 ? (
                            <span className="adm-hint">—</span>
                          ) : (
                            row.variants.map((variant) => (
                              <span key={variant.id} className={`adm-chip ${variant.status === "READY" ? "adm-chip--green" : variant.status === "FAILED" ? "adm-chip--red" : "adm-chip--gold"}`}>
                                {variant.status}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="adm-mono" style={{ maxWidth: 320 }}>
                        {row.variants.length === 0 ? (
                          <span className="adm-hint">—</span>
                        ) : (
                          row.variants.map((variant) => (
                            <div key={variant.id} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={variant.hlsPath}>
                              {variant.providerId}: {variant.hlsPath}
                            </div>
                          ))
                        )}
                      </td>
                      <td>
                        {detail ? (
                          <Link href={`/anime/${detail.id}`} className="adm-btn adm-btn--secondary adm-btn--sm">
                            Manage
                          </Link>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
