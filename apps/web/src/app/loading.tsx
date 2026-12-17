import { Skeleton } from "@ssa/ui";

export default function Loading() {
  return (
    <div className="ssa-container ssa-page" aria-busy="true" aria-label="Loading page">
      <Skeleton className="ssa-skeleton--title" />
      <Skeleton style={{ height: 18, width: "min(520px, 80%)", marginTop: 10 }} />
      <div className="ssa-grid ssa-grid--cards" style={{ marginTop: 28 }}>
        {Array.from({ length: 12 }).map((_, index) => (
          <Skeleton key={index} className="ssa-skeleton--poster" />
        ))}
      </div>
    </div>
  );
}
