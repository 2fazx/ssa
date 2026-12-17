"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[ssa] route error:", error.message);
  }, [error]);

  const isChunkError = /Loading chunk|ChunkLoadError|Failed to fetch dynamically imported module/i.test(error.message);

  return (
    <div className="ssa-container">
      <div className="ssa-error-page">
        <div className="ssa-error-page__inner">
          <div className="ssa-error-page__code" aria-hidden="true">
            !
          </div>
          <h1 className="ssa-page-title">{isChunkError ? "A new version just went live" : "Something went wrong"}</h1>
          <p>
            {isChunkError
              ? "Reload the page to pick up the latest version of SSA."
              : "This section failed to render. Trying again usually fixes it — your progress and watchlist are safe."}
          </p>
          <div className="ssa-error-page__actions">
            {isChunkError ? (
              <button type="button" className="ssa-btn ssa-btn--primary ssa-btn--lg" onClick={() => window.location.reload()}>
                Reload
              </button>
            ) : (
              <button type="button" className="ssa-btn ssa-btn--primary ssa-btn--lg" onClick={() => reset()}>
                Try again
              </button>
            )}
            <Link href="/" className="ssa-btn ssa-btn--secondary ssa-btn--lg">
              Go home
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
