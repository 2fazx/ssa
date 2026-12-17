import { Suspense } from "react";
import type { Metadata } from "next";
import { Skeleton } from "@ssa/ui";
import { SearchClient } from "@/components/SearchClient";

export const metadata: Metadata = {
  title: "Search",
  description: "Search every anime title, studio, genre and synopsis on SSA."
};

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <div className="ssa-container ssa-page" aria-busy="true">
          <Skeleton className="ssa-skeleton--title" />
        </div>
      }
    >
      <SearchClient />
    </Suspense>
  );
}
