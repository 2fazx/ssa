import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import type { PartyClientEvent } from "@ssa/shared";
import { partyCreateSchema, partyJoinSchema } from "@ssa/shared";
import { prisma } from "../db";
import { HttpError, fail } from "../errors";
import { APP_ORIGIN } from "../env";
import { assertProfileOwnership, requireAuth } from "../auth";
import { parseInput } from "../lib/http";
import {
  addSystemMessage,
  generatePartyCode,
  partyHub,
  partyMessageDto,
  partyState
} from "../services/party";

const REACTIONS = new Set(["❤️", "😂", "🔥", "😮", "😢", "👏", "🎉", "💀", "👀", "💯"]);
const MAX_CHAT_LENGTH = 300;
const CHAT_WINDOW_MS = 3_000;
const CHAT_BURST = 5;

async function partyIdFor(code: string): Promise<string | null> {
  const party = await prisma.watchParty.findUnique({ where: { code }, select: { id: true } });
  return party?.id ?? null;
}

export async function partyRoutes(app: FastifyInstance): Promise<void> {
  app.post("/party", async (request, reply) => {
    const auth = requireAuth(request);
    const input = parseInput(partyCreateSchema, request.body);
    const profile = await assertProfileOwnership(auth.id, input.profileId);
    const anime = await prisma.anime.findUnique({ where: { id: input.animeId }, select: { id: true } });
    if (!anime) throw fail.notFound("Title not found", "anime_not_found");
    if (input.episodeId) {
      const episode = await prisma.episode.findFirst({ where: { id: input.episodeId, animeId: input.animeId }, select: { id: true } });
      if (!episode) throw fail.notFound("Episode not found for that title", "episode_not_found");
    }
    let code = generatePartyCode();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const exists = await prisma.watchParty.findUnique({ where: { code }, select: { id: true } });
      if (!exists) break;
      code = generatePartyCode();
    }
    const party = await prisma.watchParty.create({
      data: {
        code,
        hostUserId: auth.id,
        animeId: input.animeId,
        episodeId: input.episodeId ?? null,
        members: { create: { profileId: profile.id, role: "host", displayName: profile.name } },
        messages: { create: { displayName: "SSA", body: `${profile.name} started the watch party`, kind: "system" } }
      }
    });
    reply.status(201);
    return { party: await partyState(party.code) };
  });

  app.get("/party/:code", async (request) => {
    const auth = requireAuth(request);
    const { code } = request.params as { code: string };
    const normalized = code.toUpperCase();
    const state = await partyState(normalized);
    if (!state) throw fail.notFound("Party not found. Check the room code.", "party_not_found");
    // Signed-in visitors who are not yet members only get enough to confirm
    // the room before joining — never chat history, queue or member list.
    const mine = await prisma.partyMember.findFirst({
      where: { party: { code: normalized }, profile: { userId: auth.id } },
      select: { id: true }
    });
    if (!mine) {
      return {
        party: {
          ...state,
          members: [],
          messages: [],
          positionSec: 0,
          isPlaying: false
        }
      };
    }
    return { party: state };
  });

  app.post("/party/join", async (request) => {
    const auth = requireAuth(request);
    const input = parseInput(partyJoinSchema, request.body);
    const profile = await assertProfileOwnership(auth.id, input.profileId);
    const party = await prisma.watchParty.findUnique({ where: { code: input.code } });
    if (!party) throw fail.notFound("Party not found. Check the room code.", "party_not_found");
    const existing = await prisma.partyMember.findUnique({
      where: { partyId_profileId: { partyId: party.id, profileId: profile.id } }
    });
    if (!existing) {
      await prisma.partyMember.create({
        data: { partyId: party.id, profileId: profile.id, role: "guest", displayName: profile.name }
      });
      await addSystemMessage(party.code, `${profile.name} joined`);
      const state = await partyState(party.code);
      if (state) partyHub.broadcast(party.code, { type: "state", state });
    }
    const state = await partyState(party.code);
    if (!state) throw fail.notFound("Party not found. Check the room code.", "party_not_found");
    return { party: state, profileId: profile.id };
  });

  app.post("/party/:code/end", async (request) => {
    const auth = requireAuth(request);
    const { code } = request.params as { code: string };
    const body = request.body as Record<string, unknown> | null;
    const profileId = typeof body?.profileId === "string" ? body.profileId : "";
    if (!profileId) throw fail.badRequest("profileId is required", "profile_required");
    await assertProfileOwnership(auth.id, profileId);
    const party = await prisma.watchParty.findUnique({ where: { code: code.toUpperCase() } });
    if (!party) throw fail.notFound("Party not found", "party_not_found");
    const host = await prisma.partyMember.findFirst({ where: { partyId: party.id, profileId, role: "host" } });
    if (!host || party.hostUserId !== auth.id) throw fail.forbidden("Only the host can end the party", "host_only");
    partyHub.broadcast(party.code, { type: "system", body: "The host ended the party", at: Date.now() });
    await prisma.watchParty.delete({ where: { id: party.id } });
    return { ok: true };
  });

  app.get("/ws/party/:code", { websocket: true }, async (socket: WebSocket, request) => {
    // Browser WebSocket upgrades cannot use custom headers, so Origin is the
    // CSRF boundary; reject upgrades initiated by any other site.
    const wsOrigin = typeof request.headers.origin === "string" ? request.headers.origin : null;
    if (wsOrigin !== APP_ORIGIN) {
      try {
        socket.close(4403, "Origin not allowed");
      } catch {
        // already closed
      }
      return;
    }
    const send = (payload: unknown) => {
      try {
        if (socket.readyState === 1) socket.send(JSON.stringify(payload));
      } catch {
        // socket closed mid-send
      }
    };
    const close = (codeNumber: number, message: string) => {
      send({ type: "error", message });
      try {
        socket.close(codeNumber, message.slice(0, 100));
      } catch {
        // already closed
      }
    };

    const auth = request.authUser;
    if (!auth) return close(4401, "Sign in to join a watch party");
    const { code: rawCode } = request.params as { code: string };
    const code = rawCode.toUpperCase();
    const query = request.query as Record<string, unknown>;
    const profileId = typeof query.profileId === "string" ? query.profileId : "";
    if (!profileId) return close(4400, "profileId is required");

    const member = await prisma.partyMember.findFirst({
      where: { profileId, party: { code }, profile: { userId: auth.id } },
      include: { party: true }
    });
    if (!member) return close(4403, "Join the party first");

    const initial = await partyState(code);
    if (!initial) return close(4404, "Party not found");

    partyHub.join(code, socket);
    send({ type: "state", state: initial });

    let chatTimes: number[] = [];
    let queue: Promise<void> = Promise.resolve();

    const handle = async (event: PartyClientEvent) => {
      if (!event || typeof event !== "object") return;
      const partyId = await partyIdFor(code);
      if (!partyId) {
        send({ type: "error", message: "The host ended this party" });
        return;
      }
      switch (event.type) {
        case "sync": {
          if (member.role !== "host") {
            send({ type: "error", message: "Only the host controls playback" });
            return;
          }
          const positionSec = Number.isFinite(event.positionSec) ? Math.max(0, Math.min(event.positionSec, 86_400)) : 0;
          const isPlaying = Boolean(event.isPlaying);
          await prisma.watchParty.update({ where: { id: partyId }, data: { positionSec, isPlaying } });
          partyHub.broadcast(code, { type: "sync", positionSec, isPlaying, at: Date.now(), by: profileId });
          return;
        }
        case "chat": {
          const body = typeof event.body === "string" ? event.body.trim().slice(0, MAX_CHAT_LENGTH) : "";
          if (!body) return;
          const now = Date.now();
          chatTimes = chatTimes.filter((time) => now - time < CHAT_WINDOW_MS);
          if (chatTimes.length >= CHAT_BURST) {
            send({ type: "error", message: "Slow down a little" });
            return;
          }
          chatTimes.push(now);
          const row = await prisma.partyMessage.create({
            data: { partyId, profileId, displayName: member.displayName, body, kind: "chat" }
          });
          partyHub.broadcast(code, { type: "chat", message: partyMessageDto(row) });
          return;
        }
        case "reaction": {
          const emoji = typeof event.emoji === "string" && REACTIONS.has(event.emoji) ? event.emoji : null;
          if (!emoji) return;
          partyHub.broadcast(code, { type: "reaction", emoji, displayName: member.displayName, at: Date.now() });
          return;
        }
        case "resync": {
          const state = await partyState(code);
          if (state) send({ type: "state", state });
          return;
        }
        default:
          return;
      }
    };

    socket.on("message", (raw: Buffer | string) => {
      let parsed: PartyClientEvent;
      try {
        parsed = JSON.parse(raw.toString()) as PartyClientEvent;
      } catch {
        send({ type: "error", message: "Malformed message" });
        return;
      }
      // Serialize per-socket handling so bursts cannot interleave writes.
      queue = queue.then(() => handle(parsed)).catch((error) => {
        // Never echo raw database/internal messages over the socket.
        const known = error instanceof HttpError && error.status < 500;
        send({ type: "error", message: known ? error.message : "The party action could not be completed" });
      });
    });

    socket.on("close", () => {
      partyHub.leave(code, socket);
    });
    socket.on("error", () => {
      partyHub.leave(code, socket);
    });
  });
}
