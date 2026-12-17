import Link from "next/link";
import { CarouselRow } from "@ssa/ui";
import type { AnimeCardDTO } from "@ssa/shared";
import { AnimeCard } from "./AnimeCard";

export function Row({
  title,
  subtitle,
  action,
  items,
  seeAllHref
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  items: AnimeCardDTO[];
  seeAllHref?: string;
}) {
  if (items.length === 0) return null;
  return (
    <CarouselRow
      title={title}
      subtitle={subtitle}
      action={
        action ??
        (seeAllHref ? (
          <Link href={seeAllHref} className="ssa-btn ssa-btn--ghost ssa-btn--sm">
            View all
          </Link>
        ) : undefined)
      }
    >
      {items.map((anime) => (
        <AnimeCard key={anime.id} anime={anime} />
      ))}
    </CarouselRow>
  );
}
