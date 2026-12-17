"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { EmptyState, useToast } from "@ssa/ui";
import { deleteDownload, formatBytes, offlineSupported, pruneDownloads, readDownloads, subscribeDownloads, totalBytes, type DownloadRecord } from "@/lib/downloads";
import { DownloadIcon, PlayIcon } from "./icons";

export function DownloadsClient() {
  const toast = useToast();
  const [records, setRecords] = useState<DownloadRecord[] | null>(null);
  const [supported, setSupported] = useState(true);
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    setSupported(offlineSupported());
    setRecords(readDownloads());
    void pruneDownloads().then(() => setRecords(readDownloads()));
    return subscribeDownloads((event) => {
      if (event.phase === "done" || event.phase === "error") setRecords(readDownloads());
    });
  }, []);

  const remove = async (episodeId: number) => {
    setBusy(episodeId);
    try {
      await deleteDownload(episodeId);
      setRecords(readDownloads());
      toast.toast("Download removed");
    } catch (cause) {
      toast.error((cause as Error).message || "Could not remove the download");
    } finally {
      setBusy(null);
    }
  };

  const used = records ? totalBytes(records) : 0;

  return (
    <div className="ssa-container ssa-page">
      <div className="ssa-page-head">
        <nav className="ssa-breadcrumb" aria-label="Breadcrumb">
          <Link href="/">Home</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">Downloads</span>
        </nav>
        <h1 className="ssa-page-title">Offline downloads</h1>
        <p className="ssa-page-sub">
          Episodes saved in this browser&apos;s private cache. They stay available for 30 days without a connection and never
          leave your device.
        </p>
      </div>

      {!supported ? (
        <EmptyState
          icon={<DownloadIcon size={40} />}
          title="Offline downloads are not supported here"
          body="Your browser does not expose Cache Storage and service workers. Try a current Chrome, Edge, Firefox or Safari."
          action={
            <Link href="/browse" className="ssa-btn ssa-btn--primary">
              Browse anime
            </Link>
          }
        />
      ) : records === null ? (
        <p className="ssa-hint">Reading your downloads…</p>
      ) : records.length === 0 ? (
        <EmptyState
          icon={<DownloadIcon size={40} />}
          title="No downloads yet"
          body="Open any episode and press Download under the player to save it for offline viewing."
          action={
            <Link href="/browse" className="ssa-btn ssa-btn--primary">
              Find something to download
            </Link>
          }
        />
      ) : (
        <>
          <p className="ssa-hint" style={{ marginBottom: 14 }}>
            {records.length} episode{records.length === 1 ? "" : "s"} · {formatBytes(used)} stored on this device
          </p>
          <div className="ssa-stack">
            {records.map((record) => {
              const daysLeft = Math.max(0, Math.ceil((Date.parse(record.expiresAt) - Date.now()) / 86_400_000));
              return (
                <article key={record.episodeId} className="ssa-download-row">
                  <img src={record.poster} alt="" loading="lazy" />
                  <div className="ssa-download-row__copy">
                    <strong>
                      {record.animeTitle} · Episode {record.episodeNumber}
                    </strong>
                    <span style={{ fontSize: 13, color: "#d8d8d8" }}>{record.episodeTitle}</span>
                    <small>
                      {formatBytes(record.bytes)} · {record.variantLabel} · Expires in {daysLeft} day{daysLeft === 1 ? "" : "s"}
                    </small>
                  </div>
                  <div className="ssa-download-row__actions">
                    <Link href={`/offline?ep=${record.episodeId}`} className="ssa-btn ssa-btn--primary ssa-btn--sm">
                      <PlayIcon size={14} /> Play offline
                    </Link>
                    <Link href={`/watch/${record.animeSlug}?ep=${record.episodeId}`} className="ssa-btn ssa-btn--ghost ssa-btn--sm">
                      Episode page
                    </Link>
                    <button type="button" className="ssa-btn ssa-btn--secondary ssa-btn--sm" disabled={busy === record.episodeId} onClick={() => void remove(record.episodeId)}>
                      {busy === record.episodeId ? "Removing…" : "Remove"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
