"use client";

import type { AudioMode, StreamResponseDTO } from "@ssa/shared";

/**
 * Client-side stream memo. Stream URLs stay valid for two hours, so a resolved
 * response can be reused across episode switches and neighbour prefetches.
 * Short TTL keeps revoked/expired sources from going stale.
 */
const TTL_MS = 5 * 60_000;
const MAX_ENTRIES = 24;

interface Entry {
  value: StreamResponseDTO;
  expiresAt: number;
}

const entries = new Map<string, Entry>();
const inflight = new Map<string, Promise<StreamResponseDTO>>();

function keyFor(episodeId: number, audio: AudioMode): string {
  return `${episodeId}:${audio}`;
}

export function peekStream(episodeId: number, audio: AudioMode): StreamResponseDTO | null {
  const key = keyFor(episodeId, audio);
  const entry = entries.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    entries.delete(key);
    return null;
  }
  // Refresh recency for LRU eviction.
  entries.delete(key);
  entries.set(key, entry);
  return entry.value;
}

export function rememberStream(episodeId: number, audio: AudioMode, value: StreamResponseDTO): void {
  const key = keyFor(episodeId, audio);
  entries.delete(key);
  entries.set(key, { value, expiresAt: Date.now() + TTL_MS });
  while (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest === undefined) break;
    entries.delete(oldest);
  }
  // A response served as a fallback also satisfies the requested key.
  const requested = value.requestedAudio;
  if (requested && requested !== audio) {
    entries.set(keyFor(episodeId, requested), { value, expiresAt: Date.now() + TTL_MS });
  }
}

export function fetchStreamCached(
  episodeId: number,
  audio: AudioMode,
  loader: () => Promise<StreamResponseDTO>
): Promise<StreamResponseDTO> {
  const cached = peekStream(episodeId, audio);
  if (cached) return Promise.resolve(cached);
  const key = keyFor(episodeId, audio);
  const pending = inflight.get(key);
  if (pending) return pending;
  const request = loader()
    .then((value) => {
      rememberStream(episodeId, audio, value);
      return value;
    })
    .finally(() => {
      inflight.delete(key);
    });
  inflight.set(key, request);
  return request;
}

export function clearStreamCache(): void {
  entries.clear();
  inflight.clear();
}
