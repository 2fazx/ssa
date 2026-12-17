"use client";

import type { StreamResponseDTO } from "@ssa/shared";

const CACHE_NAME = "ssa-offline";
const STORE_KEY = "ssa.downloads";
const EXPIRY_DAYS = 30;
const MAX_DOWNLOADS = 24;

export interface DownloadRecord {
  episodeId: number;
  animeSlug: string;
  animeTitle: string;
  episodeNumber: number;
  episodeTitle: string;
  poster: string;
  bytes: number;
  createdAt: string;
  expiresAt: string;
  variantLabel: string;
  offlineUrl: string;
}

export type DownloadPhase = "queued" | "fetching" | "done" | "error";

export interface DownloadProgress {
  episodeId: number;
  phase: DownloadPhase;
  fetched: number;
  total: number;
  message?: string;
}

type Listener = (event: DownloadProgress) => void;

const listeners = new Set<Listener>();

export function subscribeDownloads(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit(event: DownloadProgress): void {
  for (const listener of listeners) listener(event);
}

export function offlineSupported(): boolean {
  return typeof window !== "undefined" && "caches" in window && "serviceWorker" in navigator;
}

export function readDownloads(): DownloadRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as DownloadRecord[];
    const now = Date.now();
    return parsed.filter((entry) => Date.parse(entry.expiresAt) > now).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

function writeDownloads(records: DownloadRecord[]): void {
  window.localStorage.setItem(STORE_KEY, JSON.stringify(records.slice(0, MAX_DOWNLOADS)));
}

export function totalBytes(records: DownloadRecord[] = readDownloads()): number {
  return records.reduce((sum, entry) => sum + entry.bytes, 0);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

async function fetchChecked(url: string): Promise<Response> {
  const response = await fetch(url, { credentials: "include" });
  if (!response.ok) throw new Error(`Download failed (${response.status})`);
  return response;
}

function cacheKey(pathname: string): string {
  return new URL(pathname, window.location.origin).toString();
}

function rewritePlaylist(text: string, baseUrl: string, targetPrefix: string): { text: string; urls: { remote: string; local: string }[] } {
  const urls: { remote: string; local: string }[] = [];
  const lines = text.split(/\r?\n/);
  let counter = 0;
  const mapUri = (uri: string): string => {
    if (!uri || uri.startsWith("#")) return uri;
    const absolute = new URL(uri, baseUrl).toString();
    counter += 1;
    const local = `${targetPrefix}${counter.toString().padStart(4, "0")}.bin`;
    urls.push({ remote: absolute, local });
    return local.split("/").pop() ?? local;
  };
  const output = lines.map((line) => {
    if (line.startsWith("#EXT-X-MAP:")) {
      return line.replace(/URI="([^"]+)"/, (_match, uri: string) => `URI="${mapUri(uri)}"`);
    }
    if (line.startsWith("#")) return line;
    return mapUri(line.trim());
  });
  return { text: output.join("\n"), urls };
}

/**
 * Cache one episode's best variant plus all of its segments under
 * /offline-media/{episodeId}/ so the service worker can replay it offline.
 */
export async function downloadEpisode(input: {
  animeSlug: string;
  animeTitle: string;
  poster: string;
  episodeId: number;
  episodeNumber: number;
  episodeTitle: string;
  stream: StreamResponseDTO;
}): Promise<DownloadRecord> {
  if (!offlineSupported()) throw new Error("Offline downloads need a browser with Cache Storage and service workers");
  if (input.stream.external || input.stream.variants.length === 0) {
    throw new Error("This episode is served by an external player and cannot be downloaded");
  }
  const variant = [...input.stream.variants].sort((a, b) => b.bandwidth - a.bandwidth)[0]!;
  const cache = await caches.open(CACHE_NAME);
  const prefix = `/offline-media/${input.episodeId}/`;
  emit({ episodeId: input.episodeId, phase: "fetching", fetched: 0, total: 1 });

  const playlistResponse = await fetchChecked(variant.url);
  const playlistText = await playlistResponse.text();
  const rewritten = rewritePlaylist(playlistText, variant.url, prefix);

  let bytes = 0;
  let fetched = 0;
  for (const entry of rewritten.urls) {
    const response = await fetchChecked(entry.remote);
    const blob = await response.blob();
    bytes += blob.size;
    await cache.put(cacheKey(entry.local), new Response(blob, { headers: response.headers }));
    fetched += 1;
    emit({ episodeId: input.episodeId, phase: "fetching", fetched, total: rewritten.urls.length });
  }

  const localPlaylist = new Response(rewritten.text, {
    headers: { "Content-Type": "application/vnd.apple.mpegurl" }
  });
  await cache.put(cacheKey(`${prefix}index.m3u8`), localPlaylist);

  const master = [
    "#EXTM3U",
    `#EXT-X-STREAM-INF:BANDWIDTH=${Math.max(variant.bandwidth, 1)},RESOLUTION=1920x1080`,
    "index.m3u8"
  ].join("\n");
  await cache.put(
    cacheKey(`${prefix}master.m3u8`),
    new Response(master, { headers: { "Content-Type": "application/vnd.apple.mpegurl" } })
  );

  const now = new Date();
  const record: DownloadRecord = {
    episodeId: input.episodeId,
    animeSlug: input.animeSlug,
    animeTitle: input.animeTitle,
    episodeNumber: input.episodeNumber,
    episodeTitle: input.episodeTitle,
    poster: input.poster,
    bytes,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + EXPIRY_DAYS * 86_400_000).toISOString(),
    variantLabel: variant.quality,
    offlineUrl: `${prefix}master.m3u8`
  };
  const existing = readDownloads().filter((entry) => entry.episodeId !== input.episodeId);
  writeDownloads([record, ...existing]);
  emit({ episodeId: input.episodeId, phase: "done", fetched, total: rewritten.urls.length });
  return record;
}

export async function deleteDownload(episodeId: number): Promise<void> {
  const cache = await caches.open(CACHE_NAME).catch(() => null);
  if (cache) {
    const keys = await cache.keys();
    await Promise.all(
      keys
        .filter((request) => new URL(request.url).pathname.startsWith(`/offline-media/${episodeId}/`))
        .map((request) => cache.delete(request))
    );
  }
  writeDownloads(readDownloads().filter((entry) => entry.episodeId !== episodeId));
}

export async function pruneDownloads(): Promise<void> {
  const records = readDownloads();
  const valid = records.filter((entry) => Date.parse(entry.expiresAt) > Date.now());
  if (valid.length === records.length) return;
  const cache = await caches.open(CACHE_NAME).catch(() => null);
  if (!cache) return;
  const stale = records.filter((entry) => Date.parse(entry.expiresAt) <= Date.now());
  for (const entry of stale) {
    const keys = await cache.keys();
    await Promise.all(
      keys
        .filter((request) => new URL(request.url).pathname.startsWith(`/offline-media/${entry.episodeId}/`))
        .map((request) => cache.delete(request))
    );
  }
  writeDownloads(valid);
}
