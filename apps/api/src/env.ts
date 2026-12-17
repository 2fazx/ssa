import { z } from "zod";

const boolFromString = z
  .union([z.boolean(), z.string()])
  .default("true")
  .transform((value) => (typeof value === "boolean" ? value : value !== "false" && value !== "0"));

const trustProxySchema = z
  .union([z.boolean(), z.string(), z.number()])
  .default("loopback")
  .transform((value): boolean | string => {
    if (typeof value === "boolean") return value;
    const trimmed = String(value).trim();
    if (trimmed === "false" || trimmed === "0" || trimmed === "off") return false;
    if (trimmed === "true") return true;
    // Fastify accepts hop counts as numeric strings.
    if (/^\d+$/.test(trimmed)) return String(Number(trimmed));
    return trimmed;
  });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  APP_ORIGIN: z.string().url().default("http://localhost:3000"),

  DATABASE_URL: z.string().min(1).default("postgresql://ssa:ssa@localhost:5432/ssa"),
  REDIS_URL: z.string().min(1).default("redis://localhost:6379"),
  MEILI_URL: z.string().min(1).default("http://localhost:7700"),
  MEILI_MASTER_KEY: z.string().default("ssa-meili-dev-key"),
  MEILI_INDEX: z.string().default("anime"),

  S3_ENDPOINT: z.string().default("http://localhost:9000"),
  S3_PUBLIC_URL: z.string().default("http://localhost:9000/ssa-media"),
  S3_ACCESS_KEY: z.string().default("ssa-minio"),
  S3_SECRET_KEY: z.string().default("ssa-minio-secret"),
  S3_BUCKET: z.string().default("ssa-media"),
  S3_REGION: z.string().default("us-east-1"),
  S3_FORCE_PATH_STYLE: boolFromString,

  JWT_SECRET: z.string().min(32).default("change-me-in-production-ssa-2026-hmac-secret"),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(86_400).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  RESET_TOKEN_TTL_MINUTES: z.coerce.number().int().min(5).max(120).default(30),
  TRUST_PROXY: trustProxySchema,

  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  DISCORD_CLIENT_ID: z.string().optional(),
  DISCORD_CLIENT_SECRET: z.string().optional(),
  OAUTH_REDIRECT_BASE: z.string().default("http://localhost:3000/api/auth/oauth"),

  RESEND_API_KEY: z.string().optional(),
  MAIL_FROM: z.string().default("SSA <no-reply@ssa.local>"),

  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default("mailto:admin@ssa.local"),

  PROVIDER_DEMO_ENABLED: boolFromString,
  PROVIDER_OWNED_MEDIA_ENABLED: boolFromString
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
  throw new Error(`Invalid environment: ${issues}`);
}

const value = parsed.data;

/**
 * Production fails closed: no development defaults for secrets, no plain-HTTP
 * public origins, and no placeholder credentials. Dev/test keep local defaults
 * so `pnpm dev` and vitest still work with zero configuration.
 */
const DEFAULT_JWT_SECRET = "change-me-in-production-ssa-2026-hmac-secret";
const DEV_PLACEHOLDERS = new Set([
  "ssa",
  "ssa-minio",
  "ssa-minio-secret",
  "ssa-meili-dev-key",
  "change-me-in-production-ssa-2026-hmac-secret",
  "password",
  "changeme"
]);

function requireHttps(name: string, url: string): void {
  let protocol: string;
  try {
    protocol = new URL(url).protocol;
  } catch {
    throw new Error(`Invalid environment: ${name} must be a valid URL`);
  }
  if (protocol !== "https:") {
    throw new Error(`Invalid environment: ${name} must use https:// in production`);
  }
}

function isPlaceholder(secret: string | undefined): boolean {
  if (!secret) return true;
  const normalized = secret.trim().toLowerCase();
  if (!normalized || DEV_PLACEHOLDERS.has(normalized)) return true;
  if (/(change-?me|replace-?me|example|dev-?key|default)/i.test(normalized)) return true;
  return false;
}

export function assertProductionEnv(input: typeof value): string[] {
  const problems: string[] = [];
  if (input.JWT_SECRET === DEFAULT_JWT_SECRET || input.JWT_SECRET.length < 32 || /change-?me/i.test(input.JWT_SECRET)) {
    problems.push("JWT_SECRET must be a random secret of at least 32 characters (generate with: openssl rand -base64 48)");
  }
  try {
    requireHttps("APP_ORIGIN", input.APP_ORIGIN);
  } catch (error) {
    problems.push((error as Error).message);
  }
  try {
    requireHttps("OAUTH_REDIRECT_BASE", input.OAUTH_REDIRECT_BASE);
  } catch (error) {
    problems.push((error as Error).message);
  }
  try {
    const origin = new URL(input.APP_ORIGIN).origin;
    const apiOrigin = new URL(input.OAUTH_REDIRECT_BASE).origin;
    if (origin !== apiOrigin) {
      problems.push("OAUTH_REDIRECT_BASE must share the APP_ORIGIN origin so OAuth cookies stay first-party");
    }
  } catch {
    // Already reported above.
  }
  try {
    requireHttps("S3_PUBLIC_URL", input.S3_PUBLIC_URL);
  } catch (error) {
    problems.push((error as Error).message);
  }
  if (/@localhost[:/]/.test(input.DATABASE_URL) || /:ssa@/.test(input.DATABASE_URL)) {
    problems.push("DATABASE_URL must not use the development ssa:ssa credentials in production");
  }
  if (isPlaceholder(input.MEILI_MASTER_KEY)) problems.push("MEILI_MASTER_KEY must be set to a strong secret");
  if (isPlaceholder(input.S3_ACCESS_KEY) || isPlaceholder(input.S3_SECRET_KEY)) {
    problems.push("S3_ACCESS_KEY and S3_SECRET_KEY must be set to strong values");
  }
  if (input.PROVIDER_DEMO_ENABLED) {
    problems.push("PROVIDER_DEMO_ENABLED must be false in production (demo streams are public-sample content only)");
  }
  return problems;
}

if (value.NODE_ENV === "production") {
  const problems = assertProductionEnv(value);
  if (problems.length > 0) {
    throw new Error(`Refusing to start with insecure production configuration:\n- ${problems.join("\n- ")}`);
  }
}

export const env = value;
export const isProduction = env.NODE_ENV === "production";
export const isTest = env.NODE_ENV === "test";

/** Base URL for OAuth callbacks; request-supplied redirect URIs are never trusted. */
export function oauthRedirectUri(provider: "google" | "discord"): string {
  return `${env.OAUTH_REDIRECT_BASE.replace(/\/$/, "")}/${provider}`;
}

/** Absolute origin for links in emails (password reset). */
export const publicAppOrigin = env.APP_ORIGIN.replace(/\/$/, "");

/** Canonical origin used for CORS and CSRF/WebSocket Origin checks. */
export const APP_ORIGIN = new URL(env.APP_ORIGIN).origin;
