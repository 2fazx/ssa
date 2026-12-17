import { readdir, readFile, stat } from "node:fs/promises";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import path from "node:path";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { s3ClientFromConfig } from "@ssa/providers";
import { env } from "./env";

export const ownedConfig = {
  endpoint: env.S3_ENDPOINT,
  region: env.S3_REGION,
  bucket: env.S3_BUCKET,
  accessKey: env.S3_ACCESS_KEY,
  secretKey: env.S3_SECRET_KEY,
  publicUrl: env.S3_PUBLIC_URL.replace(/\/$/, ""),
  forcePathStyle: env.S3_FORCE_PATH_STYLE !== "false"
};

export const s3 = s3ClientFromConfig(ownedConfig);

const CONTENT_TYPES: Record<string, string> = {
  ".m3u8": "application/vnd.apple.mpegurl",
  ".m4s": "video/iso.segment",
  ".mp4": "video/mp4",
  ".json": "application/json",
  ".vtt": "text/vtt",
  ".ts": "video/mp2t",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp"
};

export function contentTypeFor(file: string): string {
  return CONTENT_TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";
}

export async function listFilesRecursive(root: string): Promise<string[]> {
  const out: string[] = [];
  const entries = await readdir(root, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await listFilesRecursive(full)));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

export async function uploadDirectory(root: string, prefix: string): Promise<string[]> {
  const files = await listFilesRecursive(root);
  const uploaded: string[] = [];
  for (const file of files) {
    const relative = path.relative(root, file).split(path.sep).join("/");
    const key = `${prefix.replace(/\/$/, "")}/${relative}`;
    const body = await readFile(file);
    await s3.send(
      new PutObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
        Body: body,
        ContentType: contentTypeFor(file),
        CacheControl: relative.endsWith(".m3u8") ? "public, max-age=60" : "public, max-age=31536000, immutable"
      })
    );
    uploaded.push(key);
  }
  return uploaded;
}

export async function uploadJson(key: string, value: unknown): Promise<string> {
  await s3.send(
    new PutObjectCommand({
      Bucket: env.S3_BUCKET,
      Key: key,
      Body: JSON.stringify(value),
      ContentType: "application/json",
      CacheControl: "public, max-age=60"
    })
  );
  return key;
}

const SAFE_STORAGE_KEY = /^(media\/uploads|artwork|media)\/[A-Za-z0-9._/-]+$/;

export async function downloadObject(key: string, destination: string): Promise<number> {
  if (!SAFE_STORAGE_KEY.test(key) || key.includes("..") || key.includes("//")) {
    throw new Error("Storage key is outside the allowed upload prefixes");
  }
  const response = await s3.send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
  if (!response.Body) throw new Error(`Object ${key} has no body`);
  const { createWriteStream } = await import("node:fs");
  const { pipeline } = await import("node:stream/promises");
  await pipeline(response.Body as NodeJS.ReadableStream, createWriteStream(destination));
  const info = await stat(destination);
  return info.size;
}

function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const parts = address.split(".").map(Number);
    const [a, b] = parts as [number, number];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a === 169 && b === 254) return true; // link-local + cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0) return true;
    if (a >= 224) return true; // multicast + reserved
    return false;
  }
  if (version === 6) {
    const lower = address.toLowerCase();
    if (lower === "::" || lower === "::1") return true;
    if (lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) return true;
    if (lower.startsWith("::ffff:")) return isPrivateAddress(lower.slice(7));
    if (lower.startsWith("ff")) return true;
    return false;
  }
  return true;
}

/**
 * SSRF guard for operator-supplied media URLs. Only HTTPS is accepted, the
 * hostname is resolved and every returned address must be public, and
 * redirects are followed manually with the same validation per hop.
 */
export async function assertSafeSourceUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Source URL is not valid");
  }
  if (url.protocol !== "https:") throw new Error("Source URL must use https");
  if (url.username || url.password) throw new Error("Source URL must not embed credentials");
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".localhost")) {
    throw new Error("Source URL host is not allowed");
  }
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new Error("Source URL resolves to a private address");
    return url;
  }
  let records: { address: string; family: number }[];
  try {
    records = await lookup(host, { all: true });
  } catch {
    throw new Error("Source URL host could not be resolved");
  }
  if (records.length === 0 || records.some((record) => isPrivateAddress(record.address))) {
    throw new Error("Source URL resolves to a private address");
  }
  return url;
}

export async function downloadUrl(url: string, destination: string, maxBytes = 8 * 1024 * 1024 * 1024): Promise<number> {
  let current = await assertSafeSourceUrl(url);
  let response: Response | null = null;
  for (let hop = 0; hop <= 4; hop += 1) {
    response = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(600_000) });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new Error("Source redirect had no location");
      current = await assertSafeSourceUrl(new URL(location, current).toString());
      continue;
    }
    break;
  }
  if (!response) throw new Error("Source download failed");
  if (response.status >= 300 && response.status < 400) throw new Error("Source redirected too many times");
  if (!response.ok || !response.body) throw new Error(`Source download failed: ${response.status}`);
  const length = Number(response.headers.get("content-length") ?? "0");
  if (length > maxBytes) throw new Error(`Source is too large (${length} bytes)`);
  const { createWriteStream } = await import("node:fs");
  const { Readable } = await import("node:stream");
  const { pipeline } = await import("node:stream/promises");
  await pipeline(Readable.fromWeb(response.body as never), createWriteStream(destination));
  const info = await stat(destination);
  if (info.size > maxBytes) throw new Error("Source exceeded the size limit while downloading");
  return info.size;
}

export function publicUrlFor(key: string): string {
  return `${ownedConfig.publicUrl}/${key.split("/").map(encodeURIComponent).join("/")}`;
}
