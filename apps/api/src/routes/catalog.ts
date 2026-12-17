import type { FastifyInstance } from "fastify";
import { animeQuerySchema, commentSchema, ratingSchema } from "@ssa/shared";
import { prisma } from "../db";
import { fail } from "../errors";
import { requireAuth, assertProfileOwnership } from "../auth";
import { parseInput, sendJson, weekEndInZone, weekStartInZone } from "../lib/http";
import { animeDetail } from "../lib/format";
import { animeBySlug, browseAnime, kidsMaxAge, searchAnime } from "../services/catalog";
import { homeRows } from "../services/home";

function resolveTimezone(value: unknown): string {
  if (typeof value === "string" && value.trim()) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
      return value;
    } catch {
      // Unknown zone, fall back to UTC.
    }
  }
  return "UTC";
}

function profileIdFrom(query: Record<string, unknown>): string | undefined {
  return typeof query.profileId === "string" && query.profileId.length > 0 ? query.profileId : undefined;
}

async function schedulePayload(start: Date, timezone: string) {
  const end = weekEndInZone(start, timezone);
  const entries = await prisma.scheduleEntry.findMany({
    where: { airAt: { gte: start, lt: end } },
    include: { anime: { include: { genres: { include: { genre: true } } } } },
    orderBy: { airAt: "asc" }
  });
  return {
    weekStart: start.toISOString(),
    weekEnd: end.toISOString(),
    timezone,
    entries: entries.map((entry) => ({
      id: entry.id,
      animeId: entry.animeId,
      slug: entry.anime.slug,
      title: entry.anime.title,
      poster: entry.anime.poster,
      genres: entry.anime.genres.map((genre) => genre.genre.name),
      episodeNumber: entry.episodeNumber,
      episodeTitle: entry.title,
      airAt: entry.airAt.toISOString()
    }))
  };
}

export async function catalogRoutes(app: FastifyInstance): Promise<void> {
  app.get("/home/rows", async (request, reply) => {
    const rows = await homeRows();
    return sendJson(request, reply, rows, 30);
  });

  app.get("/genres", async (request, reply) => {
    const genres = await prisma.genre.findMany({ orderBy: { name: "asc" } });
    return sendJson(request, reply, { items: genres.map((genre) => ({ id: genre.id, name: genre.name, slug: genre.slug })) }, 300);
  });

  app.get("/anime", async (request, reply) => {
    const query = parseInput(animeQuerySchema, request.query);
    const kids = await kidsMaxAge(profileIdFrom(request.query as Record<string, unknown>), request.authUser?.id);
    const result = await browseAnime(query, kids);
    return sendJson(request, reply, result, kids ? 0 : 30);
  });

  /**
   * A profileId is only honoured when the caller is signed in AND owns it.
   * Anonymous or cross-account profileIds are ignored rather than applied, so
   * ratings and progress can never be read from someone else's profile.
   */
  async function ownedProfileId(request: { authUser: { id: string } | null }, raw: unknown): Promise<string | undefined> {
    const profileId = typeof raw === "string" && raw.length > 0 ? raw : undefined;
    if (!profileId || !request.authUser) return undefined;
    const owned = await prisma.profile.count({ where: { id: profileId, userId: request.authUser.id } });
    if (owned === 0) throw fail.forbidden("That profile is not yours", "profile_forbidden");
    return profileId;
  }

  app.get("/anime/:slug", async (request, reply) => {
    const { slug } = request.params as { slug: string };
    const profileId = await ownedProfileId(request, profileIdFrom(request.query as Record<string, unknown>));
    const result = await animeBySlug(slug, profileId);
    if (!result) throw fail.notFound("That title is not in the catalog", "anime_not_found");
    return sendJson(request, reply, animeDetail({ ...result.anime, related: result.related }, result.userRating), 0);
  });

  app.get("/anime/id/:id/episodes", async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    if (!Number.isInteger(id) || id <= 0) throw fail.badRequest("Invalid anime id", "invalid_id");
    const profileId = await ownedProfileId(request, profileIdFrom(request.query as Record<string, unknown>));
    const anime = await prisma.anime.findUnique({
      where: { id },
      include: {
        seasons: {
          orderBy: { number: "asc" },
          include: {
            episodes: {
              orderBy: { number: "asc" },
              include: {
                chapters: { orderBy: { startSec: "asc" } },
                progress: profileId ? { where: { profileId }, take: 1 } : false
              }
            }
          }
        }
      }
    });
    if (!anime) throw fail.notFound("That title is not in the catalog", "anime_not_found");
    return sendJson(
      request,
      reply,
      {
        animeId: anime.id,
        slug: anime.slug,
        title: anime.title,
        seasons: anime.seasons.map((season) => ({
          id: season.id,
          number: season.number,
          title: season.title,
          synopsis: season.synopsis,
          episodes: season.episodes.map((episode) => ({
            id: episode.id,
            animeId: episode.animeId,
            seasonId: episode.seasonId,
            seasonNumber: season.number,
            number: episode.number,
            title: episode.title,
            synopsis: episode.synopsis,
            durationSec: episode.durationSec,
            thumb: episode.thumb,
            airDate: episode.airDate ? episode.airDate.toISOString() : null,
            arc: episode.arc,
            isFiller: episode.isFiller,
            audioMode: episode.audioMode,
            chapters: episode.chapters.map((chapter) => ({
              kind: chapter.kind,
              title: chapter.title,
              startSec: chapter.startSec,
              endSec: chapter.endSec
            })),
            progress: episode.progress[0]
              ? {
                  positionSec: episode.progress[0].positionSec,
                  durationSec: episode.progress[0].durationSec,
                  completed: episode.progress[0].completed,
                  updatedAt: episode.progress[0].updatedAt.toISOString()
                }
              : null
          }))
        }))
      },
      0
    );
  });

  app.get("/search", async (request, reply) => {
    const query = parseInput(animeQuerySchema, request.query);
    const kids = await kidsMaxAge(profileIdFrom(request.query as Record<string, unknown>), request.authUser?.id);
    const result = await searchAnime(query, kids);
    return sendJson(request, reply, result, 0);
  });

  app.get("/schedule", async (request, reply) => {
    const query = request.query as Record<string, unknown>;
    const timezone = resolveTimezone(query.tz);
    let start = weekStartInZone(new Date(), timezone);
    if (typeof query.week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(query.week)) {
      const [year, month, day] = query.week.split("-").map(Number);
      start = weekStartInZone(new Date(Date.UTC(year!, month! - 1, day!)), timezone);
    }
    return sendJson(request, reply, await schedulePayload(start, timezone), 30);
  });

  app.get("/comments", async (request) => {
    const animeId = Number((request.query as Record<string, unknown>).animeId);
    if (!Number.isInteger(animeId) || animeId <= 0) throw fail.badRequest("animeId is required", "invalid_anime");
    const comments = await prisma.comment.findMany({
      where: { animeId },
      include: { profile: { select: { name: true, avatar: true } } },
      orderBy: { createdAt: "desc" },
      take: 100
    });
    return {
      items: comments.map((comment) => ({
        id: comment.id,
        animeId: comment.animeId,
        profileId: comment.profileId,
        profileName: comment.profile.name,
        avatar: comment.profile.avatar,
        body: comment.body,
        createdAt: comment.createdAt.toISOString()
      }))
    };
  });

  app.post("/comments", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request, reply) => {
    const auth = requireAuth(request);
    const input = parseInput(commentSchema, request.body);
    const profile = await assertProfileOwnership(auth.id, input.profileId);
    const anime = await prisma.anime.findUnique({ where: { id: input.animeId }, select: { id: true } });
    if (!anime) throw fail.notFound("Title not found", "anime_not_found");
    const comment = await prisma.comment.create({
      data: { animeId: input.animeId, profileId: profile.id, userId: auth.id, body: input.body }
    });
    reply.status(201);
    return {
      comment: {
        id: comment.id,
        animeId: comment.animeId,
        profileId: comment.profileId,
        profileName: profile.name,
        avatar: profile.avatar,
        body: comment.body,
        createdAt: comment.createdAt.toISOString()
      }
    };
  });

  app.delete("/comments/:id", async (request) => {
    const auth = requireAuth(request);
    const { id } = request.params as { id: string };
    const comment = await prisma.comment.findUnique({
      where: { id },
      select: { id: true, userId: true, profile: { select: { userId: true } } }
    });
    if (!comment) throw fail.notFound("Comment not found", "comment_not_found");
    const ownsComment = comment.userId === auth.id || comment.profile.userId === auth.id;
    if (!ownsComment) {
      // Re-read the role from the database; the JWT claim alone is not proof.
      const admin = await prisma.user.findUnique({ where: { id: auth.id }, select: { role: true } });
      if (!admin || admin.role !== "ADMIN") {
        throw fail.forbidden("You can only delete your own comments", "comment_forbidden");
      }
    }
    await prisma.comment.delete({ where: { id } });
    return { ok: true };
  });

  app.post("/ratings", async (request) => {
    const auth = requireAuth(request);
    const input = parseInput(ratingSchema, request.body);
    await assertProfileOwnership(auth.id, input.profileId);
    const anime = await prisma.anime.findUnique({ where: { id: input.animeId }, select: { id: true } });
    if (!anime) throw fail.notFound("Title not found", "anime_not_found");
    const rating = await prisma.rating.upsert({
      where: { profileId_animeId: { profileId: input.profileId, animeId: input.animeId } },
      update: { score: input.score, userId: auth.id },
      create: { profileId: input.profileId, animeId: input.animeId, score: input.score, userId: auth.id }
    });
    return { score: rating.score };
  });

  app.get("/flags", async () => {
    const flags = await prisma.featureFlag.findMany();
    const map: Record<string, boolean> = {
      comments: true,
      watchParty: true,
      downloads: true,
      news: true,
      kidsProfiles: true,
      schedule: true
    };
    for (const flag of flags) map[flag.key] = flag.enabled;
    return map;
  });

  app.get("/stats", async (request, reply) => {
    const [anime, episodes] = await Promise.all([prisma.anime.count(), prisma.episode.count()]);
    return sendJson(request, reply, { anime, episodes }, 60);
  });
}
