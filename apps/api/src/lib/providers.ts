import { PROVIDER_SEEDS, buildRegistry, type ResilientProvider } from "@ssa/providers";
import { env } from "../env";
import { prisma } from "../db";

let cache: { at: number; registry: Map<string, ResilientProvider> } | null = null;
const TTL_MS = 60_000;

export function invalidateProviderRegistry(): void {
  cache = null;
}

export async function providerRegistry(): Promise<Map<string, ResilientProvider>> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.registry;
  const rows = await prisma.providerSource.findMany({ where: { enabled: true } });
  const registry = buildRegistry(
    rows.map((row) => ({ id: row.id, label: row.label, kind: row.kind, config: row.config as Record<string, unknown> })),
    process.env,
    { timeoutMs: 12_000, retries: 1, backoffMs: 400, cacheTtlMs: 120_000 }
  );
  cache = { at: Date.now(), registry };
  return registry;
}

/** Idempotent provider rows so a fresh database can resolve demo streams immediately. */
export async function ensureProviderSeeds(): Promise<void> {
  const enabled: Record<string, boolean> = {
    demo: env.PROVIDER_DEMO_ENABLED,
    "owned-media": env.PROVIDER_OWNED_MEDIA_ENABLED
  };
  for (const seed of PROVIDER_SEEDS) {
    await prisma.providerSource.upsert({
      where: { id: seed.id },
      update: { label: seed.label ?? seed.id, enabled: enabled[seed.id] ?? true },
      create: {
        id: seed.id,
        label: seed.label ?? seed.id,
        kind: seed.kind,
        enabled: enabled[seed.id] ?? true,
        external: false,
        config: {}
      }
    });
  }
  invalidateProviderRegistry();
}
