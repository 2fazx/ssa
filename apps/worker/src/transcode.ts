import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Job } from "bullmq";
import { prisma } from "./db";
import { downloadObject, downloadUrl, publicUrlFor, uploadDirectory, uploadJson } from "./s3";
import { extractThumbnail, probeMedia, transcodeToHls } from "./ffmpeg";

export interface TranscodeJobData {
  episodeId: number;
  animeId: number;
  variantId: number;
  sourceUrl?: string | null;
  storageKey?: string | null;
  audioMode?: "SUB" | "DUB";
}

async function markFailed(variantId: number, message: string): Promise<void> {
  await prisma.streamVariant
    .update({ where: { id: variantId }, data: { status: "FAILED" } })
    .catch(() => undefined);
  await prisma.auditLog
    .create({
      data: {
        action: "transcode_failed",
        entity: "stream_variant",
        entityId: String(variantId),
        meta: { message: message.slice(0, 800) }
      }
    })
    .catch(() => undefined);
}

export async function processTranscode(job: Job<TranscodeJobData>): Promise<{ manifestKey: string }> {
  const data = job.data;
  const episode = await prisma.episode.findUnique({
    where: { id: data.episodeId },
    include: { anime: { select: { slug: true } }, season: { select: { number: true } } }
  });
  if (!episode) throw new Error(`Episode ${data.episodeId} no longer exists`);

  await prisma.streamVariant.update({ where: { id: data.variantId }, data: { status: "PROCESSING" } }).catch(() => undefined);

  const workDir = await mkdtemp(path.join(tmpdir(), "ssa-transcode-"));
  const sourceFile = path.join(workDir, "source.bin");
  const hlsDir = path.join(workDir, "hls");
  try {
    if (data.storageKey) {
      await job.updateProgress(5);
      await downloadObject(data.storageKey, sourceFile);
    } else if (data.sourceUrl) {
      await job.updateProgress(5);
      await downloadUrl(data.sourceUrl, sourceFile);
    } else {
      throw new Error("Transcode job has no sourceUrl or storageKey");
    }

    await job.updateProgress(20);
    const info = await probeMedia(sourceFile);
    const { renditions } = await transcodeToHls(sourceFile, hlsDir, info);
    await job.updateProgress(75);

    const baseKey = `media/${episode.anime.slug}/s${episode.season.number}/e${episode.number}`;
    const uploaded = await uploadDirectory(hlsDir, baseKey);

    const thumbFile = path.join(workDir, "thumb.jpg");
    let thumbUrl: string | null = null;
    if (await extractThumbnail(sourceFile, thumbFile, Math.min(10, Math.max(1, info.durationSec / 4)))) {
      const thumbKey = `${baseKey}/thumb.jpg`;
      const { PutObjectCommand } = await import("@aws-sdk/client-s3");
      const { readFile } = await import("node:fs/promises");
      const { s3 } = await import("./s3");
      const { env } = await import("./env");
      await s3.send(
        new PutObjectCommand({
          Bucket: env.S3_BUCKET,
          Key: thumbKey,
          Body: await readFile(thumbFile),
          ContentType: "image/jpeg",
          CacheControl: "public, max-age=31536000, immutable"
        })
      );
      thumbUrl = publicUrlFor(thumbKey);
      await prisma.episode.update({ where: { id: episode.id }, data: { thumb: thumbUrl } }).catch(() => undefined);
    }

    const manifest = {
      variants: renditions.map((rendition) => ({
        quality: rendition.quality,
        bandwidth: rendition.bandwidth,
        key: `${baseKey}/${rendition.quality}/index.m3u8`
      })),
      subtitles: [],
      durationSec: info.durationSec,
      createdAt: new Date().toISOString(),
      files: uploaded.length
    };
    const manifestKey = `${baseKey}/manifest.json`;
    await uploadJson(manifestKey, manifest);
    await job.updateProgress(95);

    await prisma.streamVariant.update({
      where: { id: data.variantId },
      data: { status: "READY", hlsPath: manifestKey, quality: "auto", bandwidth: renditions[0]?.bandwidth ?? 0 }
    });
    if (info.durationSec > 0 && episode.durationSec === 0) {
      await prisma.episode.update({ where: { id: episode.id }, data: { durationSec: info.durationSec } });
    }
    await prisma.auditLog
      .create({
        data: {
          action: "transcode_complete",
          entity: "stream_variant",
          entityId: String(data.variantId),
          meta: { manifestKey, renditions: renditions.length, files: uploaded.length }
        }
      })
      .catch(() => undefined);
    await job.updateProgress(100);
    return { manifestKey };
  } catch (error) {
    await markFailed(data.variantId, (error as Error).message);
    throw error;
  } finally {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
