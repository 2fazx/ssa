"use client";

import { createClient } from "@ssa/shared/client";

/**
 * In production Caddy serves the admin app and the API on the same origin, so
 * `/api` works with the HttpOnly `ssa_token` cookie (sent via credentials).
 * Point NEXT_PUBLIC_API_URL at the API when running `next dev` standalone on :3001.
 */
const baseUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";

export const api = createClient({ baseUrl });
