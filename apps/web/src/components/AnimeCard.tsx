import Link from "next/link";
import { Badge, Card } from "@ssa/ui";
import type { AnimeCardDTO } from "@ssa/shared";

export function AnimeCard({ anime, progress }: { anime: AnimeCardDTO; progress?: number }) {
  const hasDub = anime.audioModes.includes("DUB");
  return (
    <Card
      href={`/series/${anime.slug}`}
      title={anime.title}
      image={anime.poster}
      subtitle={`${anime.year} · ${anime.genres.slice(0, 2).join(", ") || "Anime"}`}
      progress={progress}
      linkAs={Link}
      playLabel={`Open ${anime.title}`}
      badges={
        <>
          {anime.status === "AIRING" ? <Badge tone="new">New</Badge> : null}
          {hasDub ? <Badge tone="dub">Dub</Badge> : null}
          <Badge tone="age">{anime.ageRating}</Badge>
        </>
      }
    />
  );
}

export function AnimeCardGrid({ items }: { items: AnimeCardDTO[] }) {
  return (
    <div className="ssa-grid ssa-grid--cards">
      {items.map((anime) => (
        <AnimeCard key={anime.id} anime={anime} />
      ))}
    </div>
  );
}
