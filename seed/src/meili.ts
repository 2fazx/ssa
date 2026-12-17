import { MeiliSearch } from "meilisearch";
import type { MeiliHit } from "@ssa/shared";

export interface MeiliConfig {
  url: string;
  apiKey: string;
  indexName: string;
}

function ageRank(label: string): number {
  const normalized = label.trim().toUpperCase();
  if (normalized.startsWith("TV-Y") || normalized === "G") return 0;
  if (normalized === "TV-G") return 0;
  if (normalized.startsWith("TV-PG") || normalized === "PG" || normalized === "PG-13") return 1;
  if (normalized.startsWith("TV-14")) return 2;
  if (normalized.startsWith("TV-MA") || normalized === "R" || normalized === "NC-17") return 4;
  return 2;
}

/**
 * Pushes every catalog entry into Meilisearch with the same settings and
 * document shape the API uses, so search works on the first page load after
 * seeding. Failures are reported but never abort the database seed.
 */
export async function syncSearchIndex(config: MeiliConfig, documents: MeiliHit[]): Promise<boolean> {
  const client = new MeiliSearch({ host: config.url, apiKey: config.apiKey });
  try {
    await client.health();
  } catch (error) {
    console.warn(`[seed] Meilisearch not reachable at ${config.url} (${(error as Error).message}). Skipping index sync.`);
    return false;
  }
  try {
    await client.createIndex(config.indexName, { primaryKey: "id" }).catch(() => undefined);
    const index = client.index<MeiliHit>(config.indexName);
    await index.updateSettings({
      searchableAttributes: ["title", "altTitles", "studio", "genres"],
      filterableAttributes: ["genres", "season", "year", "studio", "status", "audioModes", "ageRatingRank", "episodeCount"],
      sortableAttributes: ["popularity", "ratingAvg", "year", "seasonRank", "title"],
      typoTolerance: { enabled: true, minWordSizeForTypos: { oneTypo: 4, twoTypos: 8 } },
      pagination: { maxTotalHits: 10_000 }
    });
    const task = await index.addDocuments(documents, { primaryKey: "id" });
    console.log(
      `[seed] Meilisearch: queued ${documents.length} titles into "${config.indexName}" (task ${String(task.taskUid ?? "unknown")}).`
    );
    // Give the engine a brief moment so the index is warm for the first search request.
    await new Promise((resolve) => setTimeout(resolve, 800));
    return true;
  } catch (error) {
    console.warn(`[seed] Meilisearch sync failed: ${(error as Error).message}. The API falls back to Postgres search.`);
    return false;
  }
}

export { ageRank };
