import { Suspense } from "react";
import type { Metadata } from "next";
import { Skeleton } from "@ssa/ui";
import { OfflinePlayer } from "@/components/OfflinePlayer";

export const metadata: Metadata = {
  title: "Offline player",
  description: "Play an episode saved for offline viewing on SSA."
};

export default function OfflinePage() {
  return (
    <Suspense
      fallback={
        <div className="ssa-container ssa-page" aria-busy="true">
          <Skeleton className="ssa-skeleton--title" />
        </div>
      }
    >
      <OfflinePlayer />
    </Suspense>
  );
}
