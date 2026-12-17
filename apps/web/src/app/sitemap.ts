import type { MetadataRoute } from "next";
import { serverClient, safe } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
  const staticPaths = ["", "/browse", "/search", "/schedule", "/news", "/watchlist", "/watch-party", "/about", "/privacy", "/terms", "/help"];
  const entries: MetadataRoute.Sitemap = staticPaths.map((path) => ({
    url: `${base}${path}`,
    changeFrequency: path === "" ? "daily" : "weekly",
    priority: path === "" ? 1 : 0.6
  }));
  const client = await serverClient();
  const catalog = await safe(() => client.anime({ perPage: 100, sort: "az" }));
  for (const anime of catalog?.items ?? []) {
    entries.push({
      url: `${base}/series/${anime.slug}`,
      changeFrequency: "weekly",
      priority: 0.8
    });
  }
  return entries;
}
