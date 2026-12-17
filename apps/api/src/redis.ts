import Redis from "ioredis";
import { env } from "./env";

const globalForRedis = globalThis as unknown as { __ssaRedis?: Redis };

export const redis =
  globalForRedis.__ssaRedis ??
  new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    lazyConnect: false,
    retryStrategy(times) {
      return Math.min(times * 200, 3000);
    }
  });

redis.on("error", (error) => {
  if (env.NODE_ENV !== "test") console.error("[redis]", error.message);
});

if (env.NODE_ENV !== "production") globalForRedis.__ssaRedis = redis;

export async function cacheGet<T>(key: string): Promise<T | null> {
  try {
    const value = await redis.get(key);
    return value ? (JSON.parse(value) as T) : null;
  } catch {
    return null;
  }
}

export async function cacheSet(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  try {
    await redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
  } catch {
    // Cache is best-effort; requests fall back to Postgres.
  }
}

export async function cacheDel(...keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  try {
    await redis.del(...keys);
  } catch {
    // no-op
  }
}

export async function rateLimitHit(key: string, limit: number, windowSeconds: number): Promise<boolean> {
  try {
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, windowSeconds);
    return count > limit;
  } catch {
    return false;
  }
}
