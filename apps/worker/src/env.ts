import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().default("postgresql://ssa:ssa@localhost:5432/ssa"),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  S3_ENDPOINT: z.string().default("http://localhost:9000"),
  S3_PUBLIC_URL: z.string().default("http://localhost:9000/ssa-media"),
  S3_ACCESS_KEY: z.string().default("ssa-minio"),
  S3_SECRET_KEY: z.string().default("ssa-minio-secret"),
  S3_BUCKET: z.string().default("ssa-media"),
  S3_REGION: z.string().default("us-east-1"),
  S3_FORCE_PATH_STYLE: z.string().default("true"),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default("mailto:admin@ssa.local"),
  FFMPEG_PATH: z.string().default("ffmpeg"),
  FFPROBE_PATH: z.string().default("ffprobe"),
  TRANSCODE_MAX_HEIGHT: z.coerce.number().int().min(240).max(2160).default(1080),
  TRANSCODE_TIMEOUT_MS: z.coerce.number().int().min(60_000).max(7_200_000).default(1_800_000)
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(`Invalid worker environment: ${parsed.error.issues.map((issue) => issue.path.join(".")).join(", ")}`);
}

const value = parsed.data;

/**
 * Workers run in production next to the API; refuse to boot with the published
 * development storage/database credentials or plain-HTTP public media URLs.
 */
const PLACEHOLDERS = new Set(["ssa", "ssa-minio", "ssa-minio-secret"]);
if (value.NODE_ENV === "production") {
  const problems: string[] = [];
  if (/@localhost[:/]|:ssa@/.test(value.DATABASE_URL)) problems.push("DATABASE_URL still uses development defaults");
  if (PLACEHOLDERS.has(value.S3_ACCESS_KEY) || PLACEHOLDERS.has(value.S3_SECRET_KEY)) {
    problems.push("S3_ACCESS_KEY/S3_SECRET_KEY still use development defaults");
  }
  if (!value.S3_PUBLIC_URL.startsWith("https://")) problems.push("S3_PUBLIC_URL must use https in production");
  if (problems.length > 0) {
    throw new Error(`Refusing to start worker with insecure configuration:\n- ${problems.join("\n- ")}`);
  }
}

export const env = value;
