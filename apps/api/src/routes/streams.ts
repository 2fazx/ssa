import type { FastifyInstance } from "fastify";
import { streamQuerySchema } from "@ssa/shared";
import { fail } from "../errors";
import { parseInput, sendJson } from "../lib/http";
import { resolveEpisodeStream, verifyAssetQuery } from "../services/stream";

export async function streamRoutes(app: FastifyInstance): Promise<void> {
  app.get("/episodes/:id/stream", async (request, reply) => {
    const id = Number((request.params as { id: string }).id);
    if (!Number.isInteger(id) || id <= 0) throw fail.badRequest("Invalid episode id", "invalid_id");
    const query = parseInput(streamQuerySchema, request.query);
    const stream = await resolveEpisodeStream(id, { audio: query.audio });
    return sendJson(request, reply, stream, 0);
  });

  app.get("/streams/asset", async (request, reply) => {
    const src = verifyAssetQuery(request.query as Record<string, unknown>);
    if (!src) throw fail.forbidden("This stream link is invalid or has expired", "stream_link_invalid");
    reply.header("Cache-Control", "private, max-age=0, no-store");
    reply.header("Referrer-Policy", "no-referrer");
    return reply.redirect(src, 302);
  });
}
