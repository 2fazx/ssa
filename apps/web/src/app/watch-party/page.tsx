import { Suspense } from "react";
import type { Metadata } from "next";
import { Skeleton } from "@ssa/ui";
import { WatchPartyClient } from "@/components/WatchPartyClient";

export const metadata: Metadata = {
  title: "Watch party",
  description: "Watch anime in sync with friends. Create a room, share the code, chat and react together — free on SSA."
};

export default function WatchPartyPage() {
  return (
    <Suspense
      fallback={
        <div className="ssa-container ssa-page" aria-busy="true">
          <Skeleton className="ssa-skeleton--title" />
        </div>
      }
    >
      <WatchPartyClient />
    </Suspense>
  );
}
