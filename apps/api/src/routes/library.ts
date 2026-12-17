import type { FastifyInstance } from "fastify";
import {
  anilistImportSchema,
  malImportSchema,
  progressSchema,
  pushSubscribeSchema,
  reminderSchema,
  watchlistAddSchema,
  watchlistUpdateSchema,
  watchStatusSchema
} from "@ssa/shared";
import { computeProgress } from "@ssa/shared";
import { prisma } from "../db";
import { fail } from "../errors";
import { assertProfileOwnership, requireAuth } from "../auth";
import { env } from "../env";
import { parseInput } from "../lib/http";
import { animeCard, ANIME_INCLUDE, watchlistDto } from "../lib/format";
import { runAnilistImport, runMalImport, serializeJob } from "../services/imports";

const PROGRESS_THROTTLE_MS = 5_000;

export async function libraryRoutes(app: FastifyInstance): Promise<void> {
  // ── Watchlist ──────────────────────────────────────────────────────────
  app.get("/watchlist", async (request) => {
    const auth = requireAuth(request);
    const query = request.query as Record<string, unknown>;
    const profileId = typeof query.profileId === "string" ? query.profileId : "";
    if (!profileId) throw fail.badRequest("profileId is required", "profile_required");
    await assertProfileOwnership(auth.id, profileId);
    const status = typeof query.status === "string" ? watchStatusSchema.parse(query.status) : undefined;
    const items = await prisma.watchlistItem.findMany({
      where: { profileId, ...(status ? { status } : {}) },
      include: { anime: { include: ANIME_INCLUDE } },
      orderBy: { updatedAt: "desc" }
    });
    return { items: items.map(watchlistDto) };
  });

  app.post("/watchlist", async (request, reply) => {
    const auth = requireAuth(request);
    const input = parseInput(watchlistAddSchema, request.body);
    await assertProfileOwnership(auth.id, input.profileId);
    const anime = await prisma.anime.findUnique({ where: { id: input.animeId }, select: { id: true } });
    if (!anime) throw fail.notFound("Title not found", "anime_not_found");
    const item = await prisma.watchlistItem.upsert({
      where: { profileId_animeId: { profileId: input.profileId, animeId: input.animeId } },
      update: { status: input.status },
      create: { profileId: input.profileId, animeId: input.animeId, status: input.status },
      include: { anime: { include: ANIME_INCLUDE } }
    });
    reply.status(201);
    return { item: watchlistDto(item) };
  });

  app.patch("/watchlist/:id", async (request) => {
    const auth = requireAuth(request);
    const { id } = request.params as { id: string };
    const input = parseInput(watchlistUpdateSchema, request.body);
    const existing = await prisma.watchlistItem.findUnique({
      where: { id },
      include: { profile: { select: { userId: true } } }
    });
    if (!existing) throw fail.notFound("Watchlist item not found", "watchlist_not_found");
    if (existing.profile.userId !== auth.id) throw fail.forbidden("That item is not yours", "watchlist_forbidden");
    const item = await prisma.watchlistItem.update({
      where: { id },
      data: { status: input.status },
      include: { anime: { include: ANIME_INCLUDE } }
    });
    return { item: watchlistDto(item) };
  });

  app.delete("/watchlist/:id", async (request) => {
    const auth = requireAuth(request);
    const { id } = request.params as { id: string };
    const existing = await prisma.watchlistItem.findUnique({
      where: { id },
      include: { profile: { select: { userId: true } } }
    });
    if (!existing) throw fail.notFound("Watchlist item not found", "watchlist_not_found");
    if (existing.profile.userId !== auth.id) throw fail.forbidden("That item is not yours", "watchlist_forbidden");
    await prisma.watchlistItem.delete({ where: { id } });
    return { ok: true };
  });

  // ── Progress ───────────────────────────────────────────────────────────
  app.post("/progress", { config: { rateLimit: { max: 120, timeWindow: "1 minute" } } }, async (request) => {
    const auth = requireAuth(request);
    const input = parseInput(progressSchema, request.body);
    await assertProfileOwnership(auth.id, input.profileId);
    const episode = await prisma.episode.findUnique({
      where: { id: input.episodeId },
      select: { id: true, animeId: true, durationSec: true }
    });
    if (!episode) throw fail.notFound("Episode not found", "episode_not_found");

    const existing = await prisma.watchProgress.findUnique({
      where: { profileId_episodeId: { profileId: input.profileId, episodeId: input.episodeId } }
    });
    if (existing && !input.force && Date.now() - existing.updatedAt.getTime() < PROGRESS_THROTTLE_MS) {
      return {
        progress: {
          positionSec: existing.positionSec,
          durationSec: existing.durationSec,
          completed: existing.completed
        }
      };
    }

    const duration = input.durationSec > 0 ? input.durationSec : episode.durationSec;
    const snapshot = computeProgress(input.positionSec, duration);
    const completed = input.completed ?? snapshot.completed;
    const row = await prisma.watchProgress.upsert({
      where: { profileId_episodeId: { profileId: input.profileId, episodeId: input.episodeId } },
      update: {
        positionSec: snapshot.positionSec,
        durationSec: snapshot.durationSec,
        completed,
        animeId: episode.animeId
      },
      create: {
        profileId: input.profileId,
        episodeId: input.episodeId,
        animeId: episode.animeId,
        positionSec: snapshot.positionSec,
        durationSec: snapshot.durationSec,
        completed
      }
    });
    return { progress: { positionSec: row.positionSec, durationSec: row.durationSec, completed: row.completed } };
  });

  app.get("/progress/continue", async (request) => {
    const auth = requireAuth(request);
    const profileId = typeof (request.query as Record<string, unknown>).profileId === "string"
      ? ((request.query as Record<string, unknown>).profileId as string)
      : "";
    if (!profileId) throw fail.badRequest("profileId is required", "profile_required");
    await assertProfileOwnership(auth.id, profileId);
    const rows = await prisma.watchProgress.findMany({
      where: { profileId, positionSec: { gt: 5 } },
      orderBy: { updatedAt: "desc" },
      take: 24,
      include: {
        anime: { include: ANIME_INCLUDE },
        episode: { select: { id: true, number: true, title: true } }
      }
    });
    const items = [];
    for (const row of rows) {
      const next = await prisma.episode.findFirst({
        where: { animeId: row.animeId, number: { gt: row.episode.number } },
        orderBy: { number: "asc" },
        select: { id: true, number: true, season: { select: { number: true } } }
      });
      if (row.completed && !next) continue;
      const total = await prisma.episode.count({ where: { animeId: row.animeId } });
      const card = animeCard(row.anime);
      items.push({
        animeId: card.id,
        slug: card.slug,
        title: card.title,
        poster: card.poster,
        banner: card.banner,
        episodeId: row.episode.id,
        episodeNumber: row.episode.number,
        seasonNumber: 1,
        episodeTitle: row.episode.title,
        positionSec: row.completed ? 0 : row.positionSec,
        durationSec: row.durationSec,
        completed: row.completed,
        updatedAt: row.updatedAt.toISOString(),
        nextEpisodeId: next?.id ?? null,
        nextEpisodeNumber: next?.number ?? null,
        nextSeasonNumber: next?.season.number ?? null,
        totalEpisodes: total
      });
    }
    return { items };
  });

  app.delete("/progress", async (request) => {
    const auth = requireAuth(request);
    const query = request.query as Record<string, unknown>;
    const profileId = typeof query.profileId === "string" ? query.profileId : "";
    const animeId = Number(query.animeId);
    if (!profileId || !Number.isInteger(animeId)) throw fail.badRequest("profileId and animeId are required", "invalid_request");
    await assertProfileOwnership(auth.id, profileId);
    await prisma.watchProgress.deleteMany({ where: { profileId, animeId } });
    return { ok: true };
  });

  // ── Reminders ──────────────────────────────────────────────────────────
  app.get("/reminders", async (request) => {
    const auth = requireAuth(request);
    const profileId = typeof (request.query as Record<string, unknown>).profileId === "string"
      ? ((request.query as Record<string, unknown>).profileId as string)
      : "";
    if (!profileId) throw fail.badRequest("profileId is required", "profile_required");
    await assertProfileOwnership(auth.id, profileId);
    const items = await prisma.reminder.findMany({ where: { profileId }, orderBy: { createdAt: "desc" } });
    return { items: items.map((reminder) => ({ id: reminder.id, scheduleEntryId: reminder.scheduleEntryId })) };
  });

  app.post("/reminders", async (request, reply) => {
    const auth = requireAuth(request);
    const input = parseInput(reminderSchema, request.body);
    await assertProfileOwnership(auth.id, input.profileId);
    const entry = await prisma.scheduleEntry.findUnique({ where: { id: input.scheduleEntryId } });
    if (!entry) throw fail.notFound("Schedule entry not found", "schedule_not_found");
    const reminder = await prisma.reminder.upsert({
      where: { profileId_scheduleEntryId: { profileId: input.profileId, scheduleEntryId: input.scheduleEntryId } },
      update: {},
      create: { userId: auth.id, profileId: input.profileId, scheduleEntryId: input.scheduleEntryId }
    });
    reply.status(201);
    return { reminder: { id: reminder.id, scheduleEntryId: reminder.scheduleEntryId } };
  });

  app.delete("/reminders/:scheduleEntryId", async (request) => {
    const auth = requireAuth(request);
    const scheduleEntryId = Number((request.params as { scheduleEntryId: string }).scheduleEntryId);
    const profileId = typeof (request.query as Record<string, unknown>).profileId === "string"
      ? ((request.query as Record<string, unknown>).profileId as string)
      : "";
    if (!Number.isInteger(scheduleEntryId) || !profileId) throw fail.badRequest("Invalid reminder", "invalid_request");
    await assertProfileOwnership(auth.id, profileId);
    await prisma.reminder.deleteMany({ where: { profileId, scheduleEntryId } });
    return { ok: true };
  });

  // ── Notifications ──────────────────────────────────────────────────────
  app.get("/notifications", async (request) => {
    const auth = requireAuth(request);
    const items = await prisma.notification.findMany({
      where: { userId: auth.id },
      orderBy: { createdAt: "desc" },
      take: 50
    });
    return {
      items: items.map((item) => ({
        id: item.id,
        type: item.type,
        title: item.title,
        body: item.body,
        href: item.href,
        readAt: item.readAt ? item.readAt.toISOString() : null,
        createdAt: item.createdAt.toISOString()
      }))
    };
  });

  app.post("/notifications/read-all", async (request) => {
    const auth = requireAuth(request);
    await prisma.notification.updateMany({ where: { userId: auth.id, readAt: null }, data: { readAt: new Date() } });
    return { ok: true };
  });

  app.post("/notifications/:id/read", async (request) => {
    const auth = requireAuth(request);
    const { id } = request.params as { id: string };
    const result = await prisma.notification.updateMany({ where: { id, userId: auth.id }, data: { readAt: new Date() } });
    if (result.count === 0) throw fail.notFound("Notification not found", "notification_not_found");
    return { ok: true };
  });

  // ── Push ───────────────────────────────────────────────────────────────
  app.get("/push/key", async () => ({ publicKey: env.VAPID_PUBLIC_KEY || null }));

  app.post("/push/subscribe", async (request) => {
    const auth = requireAuth(request);
    const input = parseInput(pushSubscribeSchema, request.body);
    const existing = await prisma.pushSubscription.findUnique({
      where: { endpoint: input.endpoint },
      select: { id: true, userId: true }
    });
    // A browser push endpoint is tied to the account that registered it; a
    // different account cannot take it over (which would silence the owner's
    // notifications or route them to the wrong user).
    if (existing && existing.userId !== auth.id) {
      throw fail.conflict("This push endpoint is already registered to another account", "push_endpoint_taken");
    }
    if (existing) {
      await prisma.pushSubscription.update({
        where: { id: existing.id },
        data: { p256dh: input.keys.p256dh, auth: input.keys.auth }
      });
    } else {
      await prisma.pushSubscription.create({
        data: { userId: auth.id, endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth }
      });
    }
    return { ok: true };
  });

  app.delete("/push/subscribe", async (request) => {
    const auth = requireAuth(request);
    const endpoint = typeof (request.body as Record<string, unknown> | null)?.endpoint === "string"
      ? ((request.body as Record<string, unknown>).endpoint as string)
      : "";
    if (!endpoint) throw fail.badRequest("endpoint is required", "invalid_request");
    await prisma.pushSubscription.deleteMany({ where: { endpoint, userId: auth.id } });
    return { ok: true };
  });

  // ── Devices ────────────────────────────────────────────────────────────
  app.get("/devices", async (request) => {
    const auth = requireAuth(request);
    const sessions = await prisma.session.findMany({
      where: { userId: auth.id, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastUsedAt: "desc" }
    });
    return {
      items: sessions.map((session) => ({
        id: session.id,
        userAgent: session.userAgent,
        ip: session.ip,
        createdAt: session.createdAt.toISOString(),
        lastUsedAt: session.lastUsedAt.toISOString(),
        expiresAt: session.expiresAt.toISOString(),
        current: session.id === auth.sessionId
      }))
    };
  });

  app.delete("/devices/:id", async (request) => {
    const auth = requireAuth(request);
    const { id } = request.params as { id: string };
    const result = await prisma.session.updateMany({
      where: { id, userId: auth.id, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    if (result.count === 0) throw fail.notFound("Device session not found", "device_not_found");
    return { ok: true };
  });

  // ── Imports ────────────────────────────────────────────────────────────
  app.get("/import", async (request) => {
    const auth = requireAuth(request);
    const jobs = await prisma.importJob.findMany({ where: { userId: auth.id }, orderBy: { createdAt: "desc" }, take: 20 });
    return { items: jobs.map(serializeJob) };
  });

  app.post("/import/anilist", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request) => {
    const auth = requireAuth(request);
    const input = parseInput(anilistImportSchema, request.body);
    await assertProfileOwnership(auth.id, input.profileId);
    const job = await runAnilistImport(auth.id, input.profileId, { username: input.username, token: input.token });
    return { job };
  });

  app.post("/import/mal", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (request) => {
    const auth = requireAuth(request);
    const input = parseInput(malImportSchema, request.body);
    await assertProfileOwnership(auth.id, input.profileId);
    const job = await runMalImport(auth.id, input.profileId, input.xml);
    return { job };
  });
}
