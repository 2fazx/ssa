import { createHash } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { z, ZodTypeAny } from "zod";
import { fail } from "../errors";

export function parseInput<S extends ZodTypeAny>(schema: S, input: unknown): z.output<S> {
  return schema.parse(input);
}

export function pageMeta(total: number, page: number, perPage: number) {
  return {
    page,
    perPage,
    total,
    totalPages: Math.max(1, Math.ceil(total / perPage))
  };
}

/**
 * ETag + Cache-Control JSON responses. Watchlist/progress routes stay private;
 * catalog routes opt into a shared max-age.
 */
export function sendJson(request: FastifyRequest, reply: FastifyReply, data: unknown, maxAgeSeconds = 0) {
  const body = JSON.stringify(data);
  const etag = `"${createHash("sha1").update(body).digest("base64url")}"`;
  reply.header("ETag", etag);
  reply.header(
    "Cache-Control",
    maxAgeSeconds > 0 ? `public, max-age=${maxAgeSeconds}, stale-while-revalidate=30` : "private, no-cache"
  );
  if (request.headers["if-none-match"] === etag) {
    return reply.status(304).send();
  }
  return reply.type("application/json; charset=utf-8").send(body);
}

export function parseDateOnly(value: string | undefined, fallback: Date): Date {
  if (!value) return fallback;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return fallback;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isNaN(date.getTime()) ? fallback : date;
}

export function toDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Offset of a timezone at an instant, in milliseconds (local wall clock minus UTC). */
export function timezoneOffsetMs(timeZone: string, date: Date): number {
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour12: false,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
    const parts = formatter.formatToParts(date);
    const read = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
    const asUtc = Date.UTC(read("year"), read("month") - 1, read("day"), read("hour"), read("minute"), read("second"));
    return asUtc - date.getTime();
  } catch {
    return 0;
  }
}

/** Monday 00:00 local time for the week containing `date`, expressed as a UTC instant. */
export function weekStartInZone(date: Date, timeZone: string): Date {
  const local = new Date(date.getTime() + timezoneOffsetMs(timeZone, date));
  const day = local.getUTCDay();
  const diff = day === 0 ? 6 : day - 1;
  const mondayUtc = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - diff);
  const offset = timezoneOffsetMs(timeZone, new Date(mondayUtc));
  return new Date(mondayUtc - offset);
}

export function weekEndInZone(start: Date, timeZone: string): Date {
  const guess = new Date(start.getTime() + 7 * 86_400_000);
  const offset = timezoneOffsetMs(timeZone, guess);
  return new Date(guess.getTime() - offset + timezoneOffsetMs(timeZone, start));
}

/** Validates an integer route parameter; rejects NaN, floats and negatives. */
export function positiveIntParam(value: unknown, label = "id"): number {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string" || !/^\d{1,10}$/.test(raw)) throw fail.badRequest(`Invalid ${label}`, "invalid_id");
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) throw fail.badRequest(`Invalid ${label}`, "invalid_id");
  return parsed;
}

/** Safe filename fragment for storage keys. */
export function safeFilename(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[^\w.-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 120) || "file";
}
