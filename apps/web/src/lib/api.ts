import { cookies } from "next/headers";
import { createClient, type SsaClient } from "@ssa/shared/client";

const API_BASE = `${(process.env.API_URL ?? "http://localhost:4000").replace(/\/$/, "")}/api`;

export async function serverClient(): Promise<SsaClient> {
  const store = await cookies();
  const token = store.get("ssa_token")?.value ?? null;
  return createClient({ baseUrl: API_BASE, getToken: () => token });
}

export async function currentUser() {
  try {
    const client = await serverClient();
    const { user } = await client.me();
    return user;
  } catch {
    return null;
  }
}

export async function safe<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    if (process.env.NODE_ENV !== "production") {
      console.warn("[ssa] server fetch failed:", (error as Error).message);
    }
    return null;
  }
}
