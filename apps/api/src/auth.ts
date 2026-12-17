import { createHash, randomBytes } from "node:crypto";
import argon2 from "argon2";
import { SignJWT, jwtVerify } from "jose";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Role } from "@prisma/client";
import { env, isProduction } from "./env";
import { prisma } from "./db";
import { fail } from "./errors";

/**
 * Cookie names. In production the access cookie uses the `__Host-` prefix
 * (Secure, Path=/, no Domain) so a compromised sibling host or plain HTTP
 * cannot overwrite it. The refresh cookie is scoped to /api/auth and uses the
 * `__Secure-` prefix because `__Host-` forbids a non-root path.
 */
export const ACCESS_COOKIE = isProduction ? "__Host-ssa_token" : "ssa_token";
export const REFRESH_COOKIE = isProduction ? "__Secure-ssa_refresh" : "ssa_refresh";
export const REFRESH_COOKIE_PATH = "/api/auth";

export const MAX_FAILED_LOGINS = 5;
export const LOGIN_LOCKOUT_MS = 15 * 60_000;
export const MAX_PROFILE_PIN_FAILURES = 5;
export const PROFILE_PIN_LOCKOUT_MS = 15 * 60_000;

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  displayName: string;
  tokenVersion: number;
  sessionId: string;
}

export type SessionUser = Pick<AuthUser, "id" | "email" | "role" | "displayName" | "tokenVersion">;

export function sessionUser(user: { id: string; email: string; role: Role; displayName: string; tokenVersion: number }): SessionUser {
  return { id: user.id, email: user.email, role: user.role, displayName: user.displayName, tokenVersion: user.tokenVersion };
}

declare module "fastify" {
  interface FastifyRequest {
    authUser: AuthUser | null;
  }
}

const secret = new TextEncoder().encode(env.JWT_SECRET);

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 });
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

export async function signAccessToken(user: Pick<AuthUser, "id" | "email" | "role" | "displayName" | "tokenVersion">, sessionId: string): Promise<string> {
  return new SignJWT({ email: user.email, role: user.role, name: user.displayName, tv: user.tokenVersion, sid: sessionId })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(user.id)
    .setIssuer("ssa")
    .setAudience("ssa-web")
    .setIssuedAt()
    .setExpirationTime(`${env.ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(secret);
}

export function hashRefreshToken(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

const sha256 = hashRefreshToken;

/**
 * Verifies the JWT and then checks the backing session + token version in the
 * database, so logout, password changes, account deletion and revoked devices
 * invalidate access tokens immediately instead of waiting for expiry.
 */
export async function verifyAccessToken(token: string): Promise<AuthUser | null> {
  try {
    const { payload } = await jwtVerify(token, secret, { issuer: "ssa", audience: "ssa-web", algorithms: ["HS256"] });
    if (!payload.sub || typeof payload.sid !== "string" || typeof payload.tv !== "number") return null;
    const session = await prisma.session.findUnique({
      where: { id: payload.sid },
      include: { user: { select: { id: true, email: true, role: true, displayName: true, tokenVersion: true, lockedUntil: true } } }
    });
    if (!session || session.userId !== payload.sub) return null;
    if (session.revokedAt || session.expiresAt.getTime() <= Date.now()) return null;
    if (session.user.tokenVersion !== payload.tv) return null;
    return {
      id: session.user.id,
      email: session.user.email,
      role: session.user.role,
      displayName: session.user.displayName,
      tokenVersion: session.user.tokenVersion,
      sessionId: session.id
    };
  } catch {
    return null;
  }
}

export interface CreatedSession {
  raw: string;
  sessionId: string;
}

export async function createSession(userId: string, userAgent?: string, ip?: string): Promise<CreatedSession> {
  const raw = randomBytes(48).toString("base64url");
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
  const session = await prisma.session.create({
    data: {
      userId,
      refreshTokenHash: sha256(raw),
      userAgent: userAgent?.slice(0, 300) ?? null,
      ip: ip?.slice(0, 64) ?? null,
      expiresAt
    }
  });
  return { raw, sessionId: session.id };
}

export interface RotatedSession {
  user: { id: string; email: string; role: Role; displayName: string; tokenVersion: number };
  refreshToken: string;
  sessionId: string;
}

/**
 * Rotates the refresh token. Presenting a token that was already rotated
 * (previousTokenHash) is treated as theft/replay: the session is revoked on
 * the spot and every session for that user is terminated.
 */
export async function rotateSession(rawToken: string): Promise<RotatedSession | null> {
  const hash = sha256(rawToken);
  const session = await prisma.session.findUnique({ where: { refreshTokenHash: hash }, include: { user: true } });
  if (!session) {
    const replayed = await prisma.session.findUnique({ where: { previousTokenHash: hash }, select: { userId: true, id: true } });
    if (replayed) {
      await revokeAllUserSessions(replayed.userId);
    }
    return null;
  }
  if (session.revokedAt || session.expiresAt.getTime() < Date.now()) return null;

  const nextRaw = randomBytes(48).toString("base64url");
  const nextHash = sha256(nextRaw);
  const updated = await prisma.session.updateMany({
    where: { id: session.id, refreshTokenHash: hash, revokedAt: null },
    data: {
      previousTokenHash: hash,
      refreshTokenHash: nextHash,
      lastUsedAt: new Date(),
      expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 86_400_000)
    }
  });
  if (updated.count !== 1) {
    await revokeAllUserSessions(session.userId);
    return null;
  }
  return {
    user: {
      id: session.user.id,
      email: session.user.email,
      role: session.user.role,
      displayName: session.user.displayName,
      tokenVersion: session.user.tokenVersion
    },
    refreshToken: nextRaw,
    sessionId: session.id
  };
}

export async function revokeSession(rawToken: string): Promise<void> {
  try {
    const hash = sha256(rawToken);
    await prisma.session.updateMany({
      where: { OR: [{ refreshTokenHash: hash }, { previousTokenHash: hash }], revokedAt: null },
      data: { revokedAt: new Date() }
    });
  } catch {
    // Logout must never fail the request.
  }
}

export async function revokeSessionById(sessionId: string): Promise<void> {
  await prisma.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
}

/** Revokes every active session for a user (used on password change/reset and token reuse). */
export async function revokeAllUserSessions(userId: string, exceptSessionId?: string): Promise<void> {
  await prisma.session.updateMany({
    where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
    data: { revokedAt: new Date() }
  });
}

/**
 * Bumps tokenVersion and revokes sessions so existing access and refresh
 * tokens stop working immediately after a credential change.
 */
export async function invalidateAllAuth(userId: string, options: { keepSessionId?: string } = {}): Promise<void> {
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } }),
    prisma.session.updateMany({
      where: { userId, revokedAt: null, ...(options.keepSessionId ? { id: { not: options.keepSessionId } } : {}) },
      data: { revokedAt: new Date() }
    })
  ]);
}

export async function setAuthCookies(reply: FastifyReply, user: SessionUser, sessionId: string, refreshToken: string): Promise<void> {
  const access = await signAccessToken(user, sessionId);
  reply.setCookie(ACCESS_COOKIE, access, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction,
    maxAge: env.ACCESS_TOKEN_TTL_SECONDS
  });
  reply.setCookie(REFRESH_COOKIE, refreshToken, {
    path: REFRESH_COOKIE_PATH,
    httpOnly: true,
    sameSite: "lax",
    secure: isProduction,
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 86_400
  });
  reply.header("Cache-Control", "no-store");
  reply.header("Pragma", "no-cache");
}

export function clearAuthCookies(reply: FastifyReply): void {
  const base = { path: "/", httpOnly: true, sameSite: "lax" as const, secure: isProduction };
  reply.clearCookie(ACCESS_COOKIE, base);
  reply.clearCookie(REFRESH_COOKIE, { ...base, path: REFRESH_COOKIE_PATH });
}

export function hasBearerToken(request: FastifyRequest): boolean {
  const header = request.headers.authorization;
  return Boolean(header?.startsWith("Bearer ") && header.slice(7).trim());
}

export function readAccessToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (header?.startsWith("Bearer ")) return header.slice(7).trim() || null;
  const cookie = request.cookies?.[ACCESS_COOKIE];
  return cookie ?? null;
}

export function requireAuth(request: FastifyRequest): AuthUser {
  if (!request.authUser) throw fail.unauthorized();
  return request.authUser;
}

export async function requireAdmin(request: FastifyRequest): Promise<AuthUser> {
  const user = requireAuth(request);
  // Role is re-read from the row on every request through verifyAccessToken,
  // but keep a direct check so admin routes never rely on a stale claim.
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { role: true } });
  if (!row || row.role !== "ADMIN") throw fail.forbidden("Admin access required", "admin_required");
  return user;
}

export async function assertProfileOwnership(userId: string, profileId: string) {
  const profile = await prisma.profile.findFirst({ where: { id: profileId, userId } });
  if (!profile) throw fail.notFound("Profile not found", "profile_not_found");
  return profile;
}

export function requestIp(request: FastifyRequest): string {
  return request.ip || "unknown";
}

// ── Password reset tokens ────────────────────────────────────────────────

export function hashResetToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/** Issues a single-use, expiring reset token. Only the hash is stored. */
export async function issuePasswordResetToken(userId: string): Promise<{ raw: string; expiresAt: Date }> {
  const raw = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + env.RESET_TOKEN_TTL_MINUTES * 60_000);
  await prisma.$transaction([
    prisma.passwordResetToken.updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: new Date() }
    }),
    prisma.passwordResetToken.create({
      data: { userId, tokenHash: hashResetToken(raw), expiresAt }
    })
  ]);
  return { raw, expiresAt };
}

export interface ResetTokenRecord {
  id: string;
  userId: string;
}

export async function findValidResetToken(raw: string): Promise<ResetTokenRecord | null> {
  const hash = hashResetToken(raw);
  const token = await prisma.passwordResetToken.findUnique({ where: { tokenHash: hash } });
  if (!token || token.usedAt || token.expiresAt.getTime() <= Date.now()) return null;
  return { id: token.id, userId: token.userId };
}
