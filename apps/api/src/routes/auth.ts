import type { FastifyInstance } from "fastify";
import { randomBytes } from "node:crypto";
import {
  TERMS_VERSION,
  deleteMeSchema,
  loginSchema,
  oauthSchema,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  signupSchema,
  updateMeSchema,
  userSettingsSchema
} from "@ssa/shared";
import type { Prisma } from "@prisma/client";
import { env, oauthRedirectUri, publicAppOrigin } from "../env";
import { prisma } from "../db";
import { HttpError, fail } from "../errors";
import {
  LOGIN_LOCKOUT_MS,
  MAX_FAILED_LOGINS,
  REFRESH_COOKIE,
  clearAuthCookies,
  createSession,
  findValidResetToken,
  hashPassword,
  invalidateAllAuth,
  issuePasswordResetToken,
  requireAuth,
  revokeSession,
  revokeSessionById,
  rotateSession,
  sessionUser,
  setAuthCookies,
  verifyPassword
} from "../auth";
import { parseInput } from "../lib/http";
import { userDto } from "../lib/format";
import { passwordResetEmail, sendMail } from "../services/mailer";

interface OAuthProfile {
  email: string;
  name: string;
  verified: boolean;
}

async function exchangeGoogle(code: string, redirectUri: string): Promise<OAuthProfile> {
  const body = new URLSearchParams({
    code,
    client_id: env.GOOGLE_CLIENT_ID ?? "",
    client_secret: env.GOOGLE_CLIENT_SECRET ?? "",
    redirect_uri: redirectUri,
    grant_type: "authorization_code"
  });
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });
  if (!tokenResponse.ok) throw fail.badRequest("Google rejected the sign-in code", "oauth_failed");
  const tokens = (await tokenResponse.json()) as { access_token?: string };
  if (!tokens.access_token) throw fail.badRequest("Google did not return an access token", "oauth_failed");
  const userResponse = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: `Bearer ${tokens.access_token}` }
  });
  if (!userResponse.ok) throw fail.badRequest("Could not read the Google profile", "oauth_failed");
  const profile = (await userResponse.json()) as { email?: string; name?: string; verified_email?: boolean };
  if (!profile.email) throw fail.badRequest("Google profile has no email", "oauth_failed");
  return {
    email: profile.email.toLowerCase(),
    name: profile.name ?? profile.email.split("@")[0]!,
    verified: profile.verified_email ?? false
  };
}

async function exchangeDiscord(code: string, redirectUri: string): Promise<OAuthProfile> {
  const body = new URLSearchParams({
    client_id: env.DISCORD_CLIENT_ID ?? "",
    client_secret: env.DISCORD_CLIENT_SECRET ?? "",
    code,
    grant_type: "authorization_code",
    redirect_uri: redirectUri
  });
  const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body
  });
  if (!tokenResponse.ok) throw fail.badRequest("Discord rejected the sign-in code", "oauth_failed");
  const tokens = (await tokenResponse.json()) as { access_token?: string };
  if (!tokens.access_token) throw fail.badRequest("Discord did not return an access token", "oauth_failed");
  const userResponse = await fetch("https://discord.com/api/users/@me", {
    headers: { Authorization: `Bearer ${tokens.access_token}` }
  });
  if (!userResponse.ok) throw fail.badRequest("Could not read the Discord profile", "oauth_failed");
  const profile = (await userResponse.json()) as { email?: string; username?: string; verified?: boolean };
  if (!profile.email) throw fail.badRequest("Discord profile has no email", "oauth_failed");
  return { email: profile.email.toLowerCase(), name: profile.username ?? "Viewer", verified: profile.verified ?? false };
}

async function ensureOAuthUser(profile: OAuthProfile) {
  if (!profile.verified) throw fail.forbidden("That account's email is not verified", "email_unverified");
  const now = new Date();
  const existing = await prisma.user.findUnique({ where: { email: profile.email }, include: { profiles: true } });
  if (existing) {
    if (!existing.termsAcceptedAt) {
      return prisma.user.update({
        where: { id: existing.id },
        data: { termsAcceptedAt: now, termsVersion: TERMS_VERSION },
        include: { profiles: true }
      });
    }
    return existing;
  }
  const randomPassword = randomBytes(32).toString("base64url");
  return prisma.user.create({
    data: {
      email: profile.email,
      passwordHash: await hashPassword(randomPassword),
      displayName: profile.name.slice(0, 40) || "Viewer",
      termsAcceptedAt: now,
      termsVersion: TERMS_VERSION,
      profiles: { create: { name: profile.name.slice(0, 24) || "Viewer", avatar: "avatar-1" } }
    },
    include: { profiles: true }
  });
}

let dummyHashPromise: Promise<string> | null = null;

/** Burns similar CPU time for unknown emails so login timing does not reveal accounts. */
async function dummyVerify(password: string): Promise<void> {
  if (!dummyHashPromise) dummyHashPromise = hashPassword(randomBytes(16).toString("hex"));
  const hash = await dummyHashPromise;
  await verifyPassword(hash, password);
}

function lockedError(retryAfterSeconds: number): HttpError {
  return new HttpError(429, "Too many failed sign-in attempts. Try again later.", "login_locked", {
    retryAfterSeconds: Math.max(1, retryAfterSeconds)
  });
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    "/auth/signup",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const input = parseInput(signupSchema, request.body);
      const existing = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
      if (existing) throw fail.conflict("An account with that email already exists", "email_taken");
      const now = new Date();
      const user = await prisma.user.create({
        data: {
          email: input.email,
          passwordHash: await hashPassword(input.password),
          displayName: input.displayName,
          termsAcceptedAt: now,
          termsVersion: TERMS_VERSION,
          passwordChangedAt: now,
          profiles: { create: { name: input.displayName.slice(0, 24) || "Main", avatar: "avatar-1" } }
        },
        include: { profiles: true }
      });
      const session = await createSession(user.id, request.headers["user-agent"], request.ip);
      await setAuthCookies(reply, sessionUser(user), session.sessionId, session.raw);
      reply.status(201);
      return { user: userDto(user) };
    }
  );

  app.post(
    "/auth/login",
    { config: { rateLimit: { max: 12, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const input = parseInput(loginSchema, request.body);
      const user = await prisma.user.findUnique({ where: { email: input.email }, include: { profiles: true } });
      if (!user) {
        await dummyVerify(input.password);
        throw fail.unauthorized("Email or password is incorrect", "invalid_credentials");
      }
      const now = Date.now();
      if (user.lockedUntil && user.lockedUntil.getTime() > now) {
        const retryAfter = Math.ceil((user.lockedUntil.getTime() - now) / 1000);
        reply.header("Retry-After", String(retryAfter));
        throw lockedError(retryAfter);
      }
      const valid = await verifyPassword(user.passwordHash, input.password);
      if (!valid) {
        const failures = user.failedLoginCount + 1;
        if (failures >= MAX_FAILED_LOGINS) {
          await prisma.user.update({
            where: { id: user.id },
            data: { failedLoginCount: 0, lockedUntil: new Date(Date.now() + LOGIN_LOCKOUT_MS) }
          });
          reply.header("Retry-After", String(Math.ceil(LOGIN_LOCKOUT_MS / 1000)));
          throw lockedError(Math.ceil(LOGIN_LOCKOUT_MS / 1000));
        }
        await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: failures } });
        throw fail.unauthorized("Email or password is incorrect", "invalid_credentials");
      }
      if (user.failedLoginCount !== 0 || user.lockedUntil) {
        await prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } });
      }
      const session = await createSession(user.id, request.headers["user-agent"], request.ip);
      await setAuthCookies(reply, sessionUser(user), session.sessionId, session.raw);
      return { user: userDto(user) };
    }
  );

  app.post("/auth/refresh", async (request, reply) => {
    const token = request.cookies?.[REFRESH_COOKIE];
    if (!token) {
      clearAuthCookies(reply);
      throw fail.unauthorized("Session expired", "session_expired");
    }
    const rotated = await rotateSession(token);
    if (!rotated) {
      clearAuthCookies(reply);
      throw fail.unauthorized("Session expired", "session_expired");
    }
    const user = await prisma.user.findUnique({ where: { id: rotated.user.id }, include: { profiles: true } });
    if (!user) {
      clearAuthCookies(reply);
      throw fail.unauthorized("Session expired", "session_expired");
    }
    await setAuthCookies(reply, sessionUser(user), rotated.sessionId, rotated.refreshToken);
    return { user: userDto(user) };
  });

  app.post("/auth/logout", async (request, reply) => {
    const token = request.cookies?.[REFRESH_COOKIE];
    if (token) await revokeSession(token);
    if (request.authUser) await revokeSessionById(request.authUser.sessionId);
    clearAuthCookies(reply);
    return { ok: true };
  });

  app.get("/auth/oauth/providers", async () => ({
    google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
    discord: Boolean(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET)
  }));

  app.post(
    "/auth/oauth",
    { config: { rateLimit: { max: 12, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const input = parseInput(oauthSchema, request.body);
      if (input.provider === "google" && !(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)) {
        throw fail.unavailable("Google sign-in is not configured", "oauth_disabled");
      }
      if (input.provider === "discord" && !(env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET)) {
        throw fail.unavailable("Discord sign-in is not configured", "oauth_disabled");
      }
      // The callback URI is always derived from server configuration; a
      // client-supplied redirect_uri is never accepted (prevents code theft).
      const redirectUri = oauthRedirectUri(input.provider);
      const profile =
        input.provider === "google"
          ? await exchangeGoogle(input.code, redirectUri)
          : await exchangeDiscord(input.code, redirectUri);
      const user = await ensureOAuthUser(profile);
      const session = await createSession(user.id, request.headers["user-agent"], request.ip);
      await setAuthCookies(reply, sessionUser(user), session.sessionId, session.raw);
      return { user: userDto(user) };
    }
  );

  // ── Password reset ────────────────────────────────────────────────────
  app.post(
    "/auth/password/forgot",
    { config: { rateLimit: { max: 5, timeWindow: "15 minutes" } } },
    async (request) => {
      const input = parseInput(passwordResetRequestSchema, request.body);
      const user = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true, email: true } });
      if (user) {
        const { raw } = await issuePasswordResetToken(user.id);
        const resetUrl = `${publicAppOrigin}/reset-password?token=${encodeURIComponent(raw)}`;
        try {
          await sendMail({
            to: user.email,
            subject: "Reset your SSA password",
            text: passwordResetEmail(resetUrl, env.RESET_TOKEN_TTL_MINUTES)
          });
        } catch (error) {
          request.log.error({ err: error }, "password reset email failed");
        }
      }
      // Same response whether or not the account exists.
      return { ok: true };
    }
  );

  app.post(
    "/auth/password/reset",
    { config: { rateLimit: { max: 10, timeWindow: "15 minutes" } } },
    async (request, reply) => {
      const input = parseInput(passwordResetConfirmSchema, request.body);
      const record = await findValidResetToken(input.token);
      if (!record) throw fail.badRequest("This reset link is invalid or has expired", "reset_token_invalid");
      const passwordHash = await hashPassword(input.password);
      const now = new Date();
      const consumed = await prisma.$transaction(async (tx) => {
        // Consume the presented token first. If another request already used
        // it (or it expired in the gap), abort without touching anything else.
        const result = await tx.passwordResetToken.updateMany({
          where: { id: record.id, usedAt: null, expiresAt: { gt: now } },
          data: { usedAt: now }
        });
        if (result.count !== 1) return false;
        await tx.passwordResetToken.updateMany({
          where: { userId: record.userId, usedAt: null },
          data: { usedAt: now }
        });
        await tx.user.update({
          where: { id: record.userId },
          data: {
            passwordHash,
            passwordChangedAt: now,
            tokenVersion: { increment: 1 },
            failedLoginCount: 0,
            lockedUntil: null
          }
        });
        await tx.session.updateMany({
          where: { userId: record.userId, revokedAt: null },
          data: { revokedAt: now }
        });
        return true;
      });
      clearAuthCookies(reply);
      if (!consumed) throw fail.badRequest("This reset link is invalid or has expired", "reset_token_invalid");
      return { ok: true };
    }
  );

  app.get("/auth/me", async (request) => {
    const auth = requireAuth(request);
    const user = await prisma.user.findUnique({ where: { id: auth.id }, include: { profiles: true } });
    if (!user) throw fail.unauthorized("Account no longer exists", "account_missing");
    return { user: userDto(user) };
  });

  app.patch("/auth/me", async (request) => {
    const auth = requireAuth(request);
    const input = parseInput(updateMeSchema, request.body);
    const current = await prisma.user.findUnique({ where: { id: auth.id }, include: { profiles: true } });
    if (!current) throw fail.unauthorized("Account no longer exists", "account_missing");

    const currentParsed = userSettingsSchema.safeParse(current.settings);
    const currentSettings = currentParsed.success ? currentParsed.data : {};
    const incoming = input.settings;
    const merged: Record<string, unknown> = { ...currentSettings };
    if (incoming?.playback) {
      merged.playback = { ...(currentSettings.playback ?? {}), ...incoming.playback };
    }
    if (incoming?.notifications) {
      merged.notifications = { ...(currentSettings.notifications ?? {}), ...incoming.notifications };
    }
    const validated = userSettingsSchema.parse(merged);

    const user = await prisma.user.update({
      where: { id: auth.id },
      data: {
        displayName: input.displayName ?? current.displayName,
        theme: input.theme ?? current.theme,
        settings: validated as Prisma.InputJsonValue
      },
      include: { profiles: true }
    });
    return { user: userDto(user) };
  });

  app.delete("/auth/me", async (request, reply) => {
    const auth = requireAuth(request);
    const input = parseInput(deleteMeSchema, request.body);
    const user = await prisma.user.findUnique({ where: { id: auth.id } });
    if (!user || !(await verifyPassword(user.passwordHash, input.password))) {
      throw fail.unauthorized("Password is incorrect", "invalid_password");
    }
    await invalidateAllAuth(auth.id);
    await prisma.user.delete({ where: { id: auth.id } });
    clearAuthCookies(reply);
    return { ok: true };
  });
}
