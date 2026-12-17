import { createHmac, timingSafeEqual } from "node:crypto";
import type { ProviderStream, SourceProvider } from "./types";

export interface ResilienceOptions {
  timeoutMs?: number;
  retries?: number;
  backoffMs?: number;
  cacheTtlMs?: number;
  failureThreshold?: number;
  resetMs?: number;
  now?: () => number;
}

export class ProviderTimeoutError extends Error {
  constructor(label: string, ms: number) {
    super(`${label} timed out after ${ms} ms`);
    this.name = "ProviderTimeoutError";
  }
}

export class CircuitOpenError extends Error {
  constructor(providerId: string) {
    super(`Provider ${providerId} circuit is open`);
    this.name = "CircuitOpenError";
  }
}

export class CircuitBreaker {
  private failures = 0;
  private openedAt = 0;
  private readonly threshold: number;
  private readonly resetMs: number;
  private readonly now: () => number;

  constructor(threshold = 3, resetMs = 30_000, now: () => number = Date.now) {
    this.threshold = threshold;
    this.resetMs = resetMs;
    this.now = now;
  }

  canPass(): boolean {
    if (this.failures < this.threshold) return true;
    if (this.now() - this.openedAt >= this.resetMs) {
      this.failures = 0;
      return true;
    }
    return false;
  }

  onSuccess(): void {
    this.failures = 0;
    this.openedAt = 0;
  }

  onFailure(): void {
    this.failures += 1;
    if (this.failures >= this.threshold) this.openedAt = this.now();
  }

  get isOpen(): boolean {
    return this.failures >= this.threshold && this.now() - this.openedAt < this.resetMs;
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withTimeout<T>(label: string, ms: number, run: () => Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ProviderTimeoutError(label, ms)), ms);
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function withRetry<T>(label: string, options: ResilienceOptions, run: () => Promise<T>): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 8_000;
  const retries = options.retries ?? 2;
  const backoffMs = options.backoffMs ?? 250;
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await withTimeout(label, timeoutMs, run);
    } catch (error) {
      lastError = error;
      if (attempt < retries) await sleep(backoffMs * 2 ** attempt);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`${label} failed`);
}

/**
 * Wraps a provider with timeout, retry/backoff, circuit breaker and response
 * caching. The wrapped instance keeps the same contract.
 */
export class ResilientProvider implements SourceProvider {
  private readonly inner: SourceProvider;
  private readonly options: ResilienceOptions;
  private readonly breaker: CircuitBreaker;
  private readonly cache = new Map<string, { value: unknown; expiresAt: number }>();
  private readonly now: () => number;

  constructor(inner: SourceProvider, options: ResilienceOptions = {}) {
    this.inner = inner;
    this.options = options;
    this.now = options.now ?? Date.now;
    this.breaker = new CircuitBreaker(options.failureThreshold ?? 3, options.resetMs ?? 30_000, this.now);
  }

  get id() { return this.inner.id; }
  get label() { return this.inner.label; }
  get kind() { return this.inner.kind; }
  get capabilities() { return this.inner.capabilities; }

  private async guarded<T>(label: string, key: string | null, run: () => Promise<T>): Promise<T> {
    if (!this.breaker.canPass()) throw new CircuitOpenError(this.inner.id);
    const ttl = this.options.cacheTtlMs ?? 60_000;
    if (key) {
      const cached = this.cache.get(key);
      if (cached && cached.expiresAt > this.now()) return cached.value as T;
    }
    try {
      const value = await withRetry(`${this.inner.id}:${label}`, this.options, run);
      this.breaker.onSuccess();
      if (key) {
        if (this.cache.size > 500) this.cache.clear();
        this.cache.set(key, { value, expiresAt: this.now() + ttl });
      }
      return value;
    } catch (error) {
      this.breaker.onFailure();
      throw error;
    }
  }

  search(query: string) {
    return this.guarded("search", `search:${query.toLowerCase()}`, () => this.inner.search(query));
  }

  getEpisodes(animeRef: string) {
    return this.guarded("episodes", `episodes:${animeRef}`, () => this.inner.getEpisodes(animeRef));
  }

  resolveStream(episodeRef: string, context?: Parameters<SourceProvider["resolveStream"]>[1]): Promise<ProviderStream> {
    // Stream URLs are short-lived; cache briefly to absorb double-clicks only.
    return this.guarded(
      "stream",
      `stream:${episodeRef}:${context?.audioMode ?? "SUB"}`,
      () => this.inner.resolveStream(episodeRef, context)
    );
  }

  healthCheck() {
    return this.guarded("health", null, () => this.inner.healthCheck());
  }

  invalidate(): void {
    this.cache.clear();
  }
}

/** Sign a media path with an expiry (seconds since epoch) and HMAC-SHA256 signature. */
export function signMediaPath(path: string, secret: string, expiresAtSec: number): string {
  const separator = path.includes("?") ? "&" : "?";
  const signature = createHmac("sha256", secret).update(`${path}:${expiresAtSec}`).digest("base64url");
  return `${path}${separator}exp=${expiresAtSec}&sig=${signature}`;
}

export function verifyMediaSignature(path: string, secret: string, expiresAtSec: number, signature: string, nowSec = Math.floor(Date.now() / 1000)): boolean {
  if (!Number.isFinite(expiresAtSec) || expiresAtSec < nowSec) return false;
  const expected = createHmac("sha256", secret).update(`${path}:${expiresAtSec}`).digest("base64url");
  const left = Buffer.from(expected);
  const right = Buffer.from(signature);
  return left.length === right.length && timingSafeEqual(left, right);
}
