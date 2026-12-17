import type { FastifyInstance } from "fastify";
import { profileCreateSchema, profileUpdateSchema, verifyPinSchema } from "@ssa/shared";
import { prisma } from "../db";
import { HttpError, fail } from "../errors";
import {
  MAX_PROFILE_PIN_FAILURES,
  PROFILE_PIN_LOCKOUT_MS,
  assertProfileOwnership,
  hashPassword,
  requireAuth,
  verifyPassword
} from "../auth";
import { parseInput } from "../lib/http";
import { profileDto } from "../lib/format";

const MAX_PROFILES = 5;

export async function profileRoutes(app: FastifyInstance): Promise<void> {
  app.get("/profiles", async (request) => {
    const auth = requireAuth(request);
    const profiles = await prisma.profile.findMany({ where: { userId: auth.id }, orderBy: { createdAt: "asc" } });
    return { items: profiles.map(profileDto) };
  });

  app.post("/profiles", async (request, reply) => {
    const auth = requireAuth(request);
    const input = parseInput(profileCreateSchema, request.body);
    const count = await prisma.profile.count({ where: { userId: auth.id } });
    if (count >= MAX_PROFILES) throw fail.conflict(`Accounts can have at most ${MAX_PROFILES} profiles`, "profile_limit");
    const profile = await prisma.profile.create({
      data: {
        userId: auth.id,
        name: input.name,
        avatar: input.avatar,
        isKids: input.isKids,
        kidsPinHash: input.kidsPin ? await hashPassword(input.kidsPin) : null,
        maxAgeRating: input.isKids ? (input.maxAgeRating ?? 7) : null
      }
    });
    reply.status(201);
    return { profile: profileDto(profile) };
  });

  app.patch("/profiles/:id", async (request) => {
    const auth = requireAuth(request);
    const { id } = request.params as { id: string };
    const profile = await assertProfileOwnership(auth.id, id);
    const input = parseInput(profileUpdateSchema, request.body);
    const isKids = input.isKids ?? profile.isKids;
    const data: Record<string, unknown> = {
      name: input.name ?? profile.name,
      avatar: input.avatar ?? profile.avatar,
      isKids,
      maxAgeRating: isKids ? (input.maxAgeRating ?? profile.maxAgeRating ?? 7) : null
    };
    if (input.kidsPin === null) {
      data.kidsPinHash = null;
      data.pinFailedCount = 0;
      data.pinLockedUntil = null;
    } else if (typeof input.kidsPin === "string") {
      data.kidsPinHash = await hashPassword(input.kidsPin);
      data.pinFailedCount = 0;
      data.pinLockedUntil = null;
    }
    const updated = await prisma.profile.update({ where: { id: profile.id }, data });
    return { profile: profileDto(updated) };
  });

  app.delete("/profiles/:id", async (request) => {
    const auth = requireAuth(request);
    const { id } = request.params as { id: string };
    const profile = await assertProfileOwnership(auth.id, id);
    const count = await prisma.profile.count({ where: { userId: auth.id } });
    if (count <= 1) throw fail.conflict("Keep at least one profile", "last_profile");
    await prisma.profile.delete({ where: { id: profile.id } });
    return { ok: true };
  });

  app.post("/profiles/:id/verify-pin", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (request) => {
    const auth = requireAuth(request);
    const { id } = request.params as { id: string };
    const profile = await assertProfileOwnership(auth.id, id);
    const input = parseInput(verifyPinSchema, request.body);
    if (!profile.kidsPinHash) return { valid: true };
    const now = Date.now();
    if (profile.pinLockedUntil && profile.pinLockedUntil.getTime() > now) {
      const retryAfter = Math.ceil((profile.pinLockedUntil.getTime() - now) / 1000);
      throw new HttpError(429, "Too many wrong PINs. Try again later.", "pin_locked", { retryAfterSeconds: retryAfter });
    }
    const valid = await verifyPassword(profile.kidsPinHash, input.pin);
    if (!valid) {
      const failures = profile.pinFailedCount + 1;
      if (failures >= MAX_PROFILE_PIN_FAILURES) {
        await prisma.profile.update({
          where: { id: profile.id },
          data: { pinFailedCount: 0, pinLockedUntil: new Date(Date.now() + PROFILE_PIN_LOCKOUT_MS) }
        });
        throw new HttpError(429, "Too many wrong PINs. Try again later.", "pin_locked", {
          retryAfterSeconds: Math.ceil(PROFILE_PIN_LOCKOUT_MS / 1000)
        });
      }
      await prisma.profile.update({ where: { id: profile.id }, data: { pinFailedCount: failures } });
      throw fail.forbidden("That PIN is not right", "invalid_pin");
    }
    if (profile.pinFailedCount !== 0 || profile.pinLockedUntil) {
      await prisma.profile.update({ where: { id: profile.id }, data: { pinFailedCount: 0, pinLockedUntil: null } });
    }
    return { valid: true };
  });
}
