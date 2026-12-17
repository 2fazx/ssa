import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { env } from "./env";

export interface Rendition {
  quality: string;
  height: number;
  bandwidth: number;
  audioBitrate: number;
}

export interface MediaInfo {
  durationSec: number;
  width: number;
  height: number;
}

const LADDER: Omit<Rendition, "quality">[] = [
  { height: 1080, bandwidth: 5_000_000, audioBitrate: 160_000 },
  { height: 720, bandwidth: 2_800_000, audioBitrate: 128_000 },
  { height: 480, bandwidth: 1_400_000, audioBitrate: 128_000 },
  { height: 360, bandwidth: 800_000, audioBitrate: 96_000 }
];

/** Pick the ladder up to the source height, capped by configuration; always at least 360p. */
export function renditionLadder(sourceHeight: number, maxHeight = 1080): Rendition[] {
  const cap = Math.min(sourceHeight > 0 ? sourceHeight : 360, maxHeight);
  const picked = LADDER.filter((entry) => entry.height <= cap);
  const ladder = picked.length > 0 ? picked : [LADDER[LADDER.length - 1]!];
  return ladder.map((entry) => ({ ...entry, quality: `${entry.height}p` }));
}

export function buildMasterPlaylist(renditions: Rendition[], aspectWidth: (height: number) => number = (height) => Math.round((height * 16) / 9)): string {
  const lines = ["#EXTM3U", "#EXT-X-VERSION:6"];
  for (const rendition of renditions) {
    lines.push(
      `#EXT-X-STREAM-INF:BANDWIDTH=${rendition.bandwidth},RESOLUTION=${aspectWidth(rendition.height)}x${rendition.height},CODECS="avc1.640028,mp4a.40.2"`
    );
    lines.push(`${rendition.quality}/index.m3u8`);
  }
  return `${lines.join("\n")}\n`;
}

function run(command: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${command} timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout?.on("data", (chunk) => {
      stdout += chunk.toString();
      if (stdout.length > 2_000_000) stdout = stdout.slice(-1_000_000);
    });
    child.stderr?.on("data", (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 2_000_000) stderr = stderr.slice(-1_000_000);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(`${command} exited ${code}: ${stderr.slice(-800)}`));
    });
  });
}

export async function probeMedia(file: string): Promise<MediaInfo> {
  const stdout = await run(
    env.FFPROBE_PATH,
    [
      "-v", "error",
      "-select_streams", "v:0",
      "-show_entries", "stream=width,height",
      "-show_entries", "format=duration",
      "-of", "json",
      file
    ],
    120_000
  );
  const parsed = JSON.parse(stdout) as { streams?: { width?: number; height?: number }[]; format?: { duration?: string } };
  const stream = parsed.streams?.[0];
  const duration = Number(parsed.format?.duration ?? 0);
  if (!stream || !stream.width || !stream.height) throw new Error("Source has no video stream");
  return { width: stream.width, height: stream.height, durationSec: Number.isFinite(duration) ? Math.round(duration) : 0 };
}

export async function transcodeToHls(input: string, outputDir: string, info: MediaInfo, maxHeight = env.TRANSCODE_MAX_HEIGHT): Promise<{ renditions: Rendition[]; masterPath: string }> {
  const renditions = renditionLadder(info.height, maxHeight);
  for (const rendition of renditions) {
    const target = path.join(outputDir, rendition.quality);
    await mkdir(target, { recursive: true });
    const gop = 48; // 4 s segments at 12 fps minimum; x264 keyint caps by fps below
    await run(
      env.FFMPEG_PATH,
      [
        "-y",
        "-i", input,
        "-vf", `scale=-2:${rendition.height}:flags=lanczos`,
        "-c:v", "libx264",
        "-preset", "veryfast",
        "-profile:v", "high",
        "-level", "4.1",
        "-crf", "21",
        "-maxrate", String(rendition.bandwidth),
        "-bufsize", String(rendition.bandwidth * 2),
        "-g", String(gop * 2),
        "-keyint_min", String(gop),
        "-sc_threshold", "0",
        "-c:a", "aac",
        "-b:a", String(rendition.audioBitrate),
        "-ac", "2",
        "-ar", "48000",
        "-f", "hls",
        "-hls_time", "4",
        "-hls_playlist_type", "vod",
        "-hls_segment_type", "fmp4",
        "-hls_fmp4_init_filename", "init.mp4",
        "-hls_segment_filename", path.join(target, "seg_%05d.m4s"),
        path.join(target, "index.m3u8")
      ],
      env.TRANSCODE_TIMEOUT_MS
    );
  }
  const masterPath = path.join(outputDir, "master.m3u8");
  await import("node:fs/promises").then((fs) => fs.writeFile(masterPath, buildMasterPlaylist(renditions), "utf8"));
  return { renditions, masterPath };
}

export async function extractThumbnail(input: string, output: string, atSec = 10): Promise<boolean> {
  try {
    await run(
      env.FFMPEG_PATH,
      ["-y", "-ss", String(Math.max(0, atSec)), "-i", input, "-frames:v", "1", "-vf", "scale=640:-2", "-q:v", "3", output],
      120_000
    );
    return true;
  } catch {
    return false;
  }
}
