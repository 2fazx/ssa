"use client";

import { createClient } from "@ssa/shared/client";

export const api = createClient({ baseUrl: "/api" });
