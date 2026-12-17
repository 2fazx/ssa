"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { EmptyState, Skeleton } from "@ssa/ui";
import { readDownloads, type DownloadRecord } from "@/lib/downloads";
import { Player, type PlayerHandle } from "./Player";
import { DownloadIcon } from "./icons";

export function OfflinePlayer() {
  const searchParams = useSearchParams();
  const episodeId = Number(searchParams.get("ep") ?? "");
  const [record, setRecord] = useState<DownloadRecord | null | undefined>(undefined);
  const playerRef = useRef<PlayerHandle>(null);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    setRecord(readDownloads().find((entry) => entry.episodeId === episodeId) ?? null);
    setOffline(typeof navigator !== "undefined" && navigator.onLine === false);
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, [episodeId]);

  if (record === undefined) {
    return (
      <div className="ssa-container ssa-page" aria-busy="true">
        <Skeleton className="ssa-skeleton--title" />
        <Skeleton style={{ width: "100%", aspectRatio: "16 / 9", marginTop: 12 }} />
      </div>
    );
  }

  if (record === null) {
    return (
      <div className="ssa-container ssa-page">
        <EmptyState
          icon={<DownloadIcon size={40} />}
          title="Download not found"
          body="This episode is not saved in this browser, or the download expired after 30 days."
          action={
            <Link href="/downloads" className="ssa-btn ssa-btn--primary">
              Back to downloads
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="ssa-container ssa-watch">
      <Link href="/downloads" className="ssa-watch__back">
        ← Downloads
      </Link>
      <div className="ssa-watch__stage">
        <Player
          key={record.episodeId}
          ref={playerRef}
          episodeId={record.episodeId}
          src={record.offlineUrl}
          poster={record.poster}
          title={`${record.animeTitle} — ${record.episodeTitle}`}
          subtitle={`Episode ${record.episodeNumber} · Offline`}
          autoPlay
          chapters={[]}
          intro={null}
          outro={null}
          subtitles={[]}
          audioMode="SUB"
          audioModes={["SUB"]}
        />
        <div className="ssa-watch__title-row">
          <div>
            <h1 className="ssa-watch__title">{record.episodeTitle}</h1>
            <p className="ssa-watch__sub">
              {record.animeTitle} · Episode {record.episodeNumber} · {record.variantLabel}
              {offline ? " · You are offline — playing from local cache" : " · Playing from local cache"}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
