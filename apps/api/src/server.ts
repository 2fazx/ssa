import Fastify, { type FastifyInstance } from "fastify";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import { env, isProduction } from "./env";
import { prisma, disconnectPrisma } from "./db";
import { redis } from "./redis";
import { registerErrorHandler, fail } from "./errors";
import { hasBearerToken, readAccessToken, verifyAccessToken } from "./auth";
import { closeQueues } from "./queue";
import { ensureProviderSeeds } from "./lib/providers";
import { authRoutes } from "./routes/auth";
import { profileRoutes } from "./routes/profiles";
import { catalogRoutes } from "./routes/catalog";
import { libraryRoutes } from "./routes/library";
import { streamRoutes } from "./routes/streams";
import { partyRoutes } from "./routes/party";
import { adminRoutes } from "./routes/admin";

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const APP_ORIGIN = new URL(env.APP_ORIGIN).origin;
const CSRF_HEADER_VALUE = "ssa-web";

const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "img-src 'self' data:",
  "style-src 'none'",
  "script-src 'none'"
].join("; ");

export async function buildServer(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: env.NODE_ENV === "production" ? { level: "info" } : { level: "warn" },
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 1024 * 1024
  });

  await app.register(cookie, { secret: env.JWT_SECRET });
  await app.register(cors, {
    origin: APP_ORIGIN,
    credentials: true,
    methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
    maxAge: 600
  });
  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: "1 minute",
    allowList: (request) => request.url.startsWith("/api/healthz") || request.url.startsWith("/api/readyz")
  });
  await app.register(websocket, { options: { maxPayload: 32 * 1024 } });

  registerErrorHandler(app);

  // Security headers on every API response, including errors and 404s.
  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "DENY");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("Content-Security-Policy", CONTENT_SECURITY_POLICY);
    reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
    reply.header("Cross-Origin-Resource-Policy", "same-origin");
    reply.header("Cross-Origin-Opener-Policy", "same-origin");
    if (isProduction) {
      reply.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    return payload;
  });

  app.decorateRequest("authUser", null);

  app.addHook("onRequest", async (request) => {
    // ── CSRF: reject cross-site state-changing requests ──────────────────
    // Browsers always send Origin on cross-origin unsafe requests. Requests
    // without Origin must carry our custom header (impossible cross-site
    // without a CORS preflight) or be explicitly same-origin (Sec-Fetch-Site).
    if (UNSAFE_METHODS.has(request.method)) {
      const origin = typeof request.headers.origin === "string" ? request.headers.origin : null;
      const requestedWith = request.headers["x-requested-with"];
      const fetchSite = request.headers["sec-fetch-site"];
      if (origin !== null) {
        if (origin !== APP_ORIGIN) {
          throw fail.forbidden("Cross-site request blocked", "csrf_failed");
        }
      } else if (hasBearerToken(request)) {
        // Non-browser API client using an explicit Authorization header.
      } else if (requestedWith !== CSRF_HEADER_VALUE && fetchSite !== "same-origin") {
        throw fail.forbidden("Request origin could not be verified", "csrf_failed");
      }
    }

    const token = readAccessToken(request);
    request.authUser = token ? await verifyAccessToken(token) : null;
  });

  app.get("/api/healthz", async (_request, reply) => {
    // Public liveness probe: no component inventory, version or timestamps.
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { status: "ok" };
    } catch {
      reply.status(503);
      return { status: "unavailable" };
    }
  });

  app.get("/api/readyz", async (_request, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { ready: true };
    } catch {
      reply.status(503);
      return { ready: false };
    }
  });

  await app.register(authRoutes, { prefix: "/api" });
  await app.register(profileRoutes, { prefix: "/api" });
  await app.register(catalogRoutes, { prefix: "/api" });
  await app.register(libraryRoutes, { prefix: "/api" });
  await app.register(streamRoutes, { prefix: "/api" });
  await app.register(partyRoutes, { prefix: "/api" });
  await app.register(adminRoutes, { prefix: "/api" });

  return app;
}

async function start(): Promise<void> {
  const app = await buildServer();
  try {
    await ensureProviderSeeds();
  } catch (error) {
    app.log.warn({ err: error }, "provider seed check failed (database may still be starting)");
  }
  await app.listen({ port: env.PORT, host: "0.0.0.0" });

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "shutting down");
    await app.close().catch(() => undefined);
    await closeQueues().catch(() => undefined);
    await disconnectPrisma().catch(() => undefined);
    await redis.quit().catch(() => undefined);
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

const invokedDirectly = process.argv[1]?.includes("server.");
if (invokedDirectly) {
  start().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
