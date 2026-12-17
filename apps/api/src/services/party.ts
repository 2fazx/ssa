import { randomBytes } from "node:crypto";
import type { PartyMessageDTO, PartyStateDTO } from "@ssa/shared";
import { prisma } from "../db";

type Socket = { send: (data: string) => void; readyState: number };

/** In-process fan-out for party rooms. One API container per deployment (§7). */
export class PartyHub {
  private rooms = new Map<string, Set<Socket>>();

  join(code: string, socket: Socket): void {
    const room = this.rooms.get(code) ?? new Set<Socket>();
    room.add(socket);
    this.rooms.set(code, room);
  }

  leave(code: string, socket: Socket): void {
    const room = this.rooms.get(code);
    if (!room) return;
    room.delete(socket);
    if (room.size === 0) this.rooms.delete(code);
  }

  broadcast(code: string, payload: unknown): void {
    const room = this.rooms.get(code);
    if (!room) return;
    const text = JSON.stringify(payload);
    for (const socket of room) {
      try {
        if (socket.readyState === 1) socket.send(text);
      } catch {
        // Broken sockets are dropped on close.
      }
    }
  }

  count(code: string): number {
    return this.rooms.get(code)?.size ?? 0;
  }
}

export const partyHub = new PartyHub();

export function partyMessageDto(row: {
  id: string;
  profileId: string | null;
  displayName: string;
  body: string;
  kind: string;
  createdAt: Date;
}): PartyMessageDTO {
  return {
    id: row.id,
    profileId: row.profileId,
    displayName: row.displayName,
    body: row.body,
    kind: (row.kind === "chat" || row.kind === "reaction" || row.kind === "system" ? row.kind : "chat") as PartyMessageDTO["kind"],
    createdAt: row.createdAt.toISOString()
  };
}

export async function partyState(code: string): Promise<PartyStateDTO | null> {
  const party = await prisma.watchParty.findUnique({
    where: { code },
    include: {
      anime: { select: { slug: true } },
      members: { orderBy: { joinedAt: "asc" } },
      messages: { orderBy: { createdAt: "asc" }, take: 100 }
    }
  });
  if (!party) return null;
  const episode = party.episodeId
    ? await prisma.episode.findUnique({ where: { id: party.episodeId }, select: { number: true } })
    : null;
  const host = party.members.find((member) => member.role === "host");
  return {
    id: party.id,
    code: party.code,
    animeId: party.animeId,
    episodeId: party.episodeId,
    slug: party.anime.slug,
    episodeNumber: episode?.number ?? null,
    isPlaying: party.isPlaying,
    positionSec: party.positionSec,
    updatedAt: party.updatedAt.toISOString(),
    hostProfileId: host?.profileId ?? null,
    members: party.members.map((member) => ({
      id: member.id,
      profileId: member.profileId,
      displayName: member.displayName,
      role: member.role === "host" ? "host" : "guest",
      joinedAt: member.joinedAt.toISOString()
    })),
    messages: party.messages.map(partyMessageDto)
  };
}

export async function addSystemMessage(code: string, body: string): Promise<void> {
  const party = await prisma.watchParty.findUnique({ where: { code }, select: { id: true } });
  if (!party) return;
  await prisma.partyMessage.create({
    data: { partyId: party.id, profileId: null, displayName: "SSA", body, kind: "system" }
  });
}

export function generatePartyCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  // 32 symbols^6 ≈ 2^30; rejection sampling keeps every symbol uniform.
  const limit = 256 - (256 % alphabet.length);
  let code = "";
  const bytes = randomBytes(12);
  let index = 0;
  while (code.length < 6) {
    const byte = bytes[index++];
    if (byte === undefined) {
      randomBytes(12).copy(bytes);
      index = 1;
      continue;
    }
    if (byte >= limit) continue;
    code += alphabet[byte % alphabet.length];
  }
  return code;
}
