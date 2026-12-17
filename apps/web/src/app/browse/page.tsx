import { Suspense } from "react";
import type { Metadata } from "next";
import type { GenreDTO } from "@ssa/shared";
import { serverClient, safe } from "@/lib/api";
import { BrowseClient } from "@/components/BrowseClient";
import { Skeleton } from "@ssa/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Browse anime",
  description: "Browse every free, ad-free anime title on SSA by genre, season, year, status and audio."
};

export default async function BrowsePage() {
  const client = await serverClient();
  const genresResponse = await safe(() => client.genres());
  const genres: GenreDTO[] = genresResponse?.items ?? [];
  return (
    <Suspense
      fallback={
        <div className="ssa-container ssa-page" aria-busy="true">
          <Skeleton className="ssa-skeleton--title" />
          <div className="ssa-grid ssa-grid--cards" style={{ marginTop: 24 }}>
            {Array.from({ length: 12 }).map((_, index) => (
              <Skeleton key={index} className="ssa-skeleton--poster" />
            ))}
          </div>
        </div>
      }
    >
      <BrowseClient genres={genres} />
    </Suspense>
  );
}
