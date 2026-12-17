import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Badge, CarouselRow } from "@ssa/ui";
import type { AnimeDetailDTO } from "@ssa/shared";
import { serverClient, safe } from "@/lib/api";
import { seasonLabel, statusLabel } from "@/lib/format";
import { SeriesActions } from "@/components/SeriesActions";
import { EpisodeList } from "@/components/EpisodeList";
import { Comments } from "@/components/Comments";
import { AnimeCard } from "@/components/AnimeCard";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const client = await serverClient();
  const anime = await safe(() => client.animeBySlug(slug));
  if (!anime) return { title: "Title not found" };
  return {
    title: anime.title,
    description: anime.synopsis.slice(0, 160),
    openGraph: { title: anime.title, description: anime.synopsis.slice(0, 160), images: [anime.banner] }
  };
}

export default async function SeriesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const client = await serverClient();
  const anime = await safe(() => client.animeBySlug(slug));
  if (!anime) notFound();
  const detail: AnimeDetailDTO = anime;
  const totalEpisodes = detail.seasons.reduce((sum, season) => sum + season.episodes.length, 0);
  const hasDub = detail.audioModes.includes("DUB");

  return (
    <>
      <div className="ssa-detail__hero">
        <div className="ssa-detail__bg" aria-hidden="true">
          <img src={detail.banner} alt="" />
        </div>
        <div className="ssa-detail__inner">
          <img className="ssa-detail__poster" src={detail.poster} alt={`${detail.title} poster`} />
          <div className="ssa-detail__info">
            <nav className="ssa-breadcrumb" aria-label="Breadcrumb" style={{ marginBottom: 0 }}>
              <Link href="/">Home</Link>
              <span aria-hidden="true">/</span>
              <Link href="/browse">Browse</Link>
              <span aria-hidden="true">/</span>
              <span aria-current="page">{detail.title}</span>
            </nav>
            <h1 className="ssa-detail__title">{detail.title}</h1>
            {detail.altTitles.length > 0 ? <p className="ssa-detail__alt">{detail.altTitles.slice(0, 2).join(" · ")}</p> : null}
            <div className="ssa-detail__badges">
              <Badge tone={detail.status === "AIRING" ? "new" : "neutral"}>{statusLabel(detail.status)}</Badge>
              <Badge tone="age">{detail.ageRating}</Badge>
              {detail.audioModes.map((mode) => (
                <Badge key={mode} tone={mode === "SUB" ? "sub" : "dub"}>
                  {mode}
                </Badge>
              ))}
              {hasDub ? <Badge tone="gold">Dub available</Badge> : null}
            </div>
            <div className="ssa-detail__meta">
              <span className="star">★ {detail.ratingAvg.toFixed(1)}</span>
              <span>{detail.year}</span>
              <span>{seasonLabel(detail.season, detail.year)}</span>
              <span>
                {detail.seasons.length} season{detail.seasons.length === 1 ? "" : "s"} · {totalEpisodes} episodes
              </span>
              {detail.studio ? <span>{detail.studio.name}</span> : null}
            </div>
            <div className="ssa-detail__genres">
              {detail.genres.map((genre) => (
                <Link key={genre} href={`/browse?genres=${encodeURIComponent(genre.toLowerCase().replace(/\s+/g, "-"))}`}>
                  {genre}
                </Link>
              ))}
            </div>
            <p className="ssa-detail__synopsis">{detail.synopsis}</p>
            <SeriesActions anime={detail} />
          </div>
        </div>
      </div>

      <div className="ssa-container ssa-page" style={{ paddingTop: 8 }}>
        <div className="ssa-detail__body">
          <div className="ssa-stack" style={{ gap: 28 }}>
            <EpisodeList anime={detail} />
            <Comments animeId={detail.id} />
          </div>
          <aside className="ssa-detail__side">
            <div className="ssa-panel">
              <div className="ssa-panel__head">
                <h2>Details</h2>
              </div>
              <div className="ssa-panel__body">
                <div className="ssa-stat-row">
                  <span>Studio</span>
                  <span>{detail.studio?.name ?? "Independent"}</span>
                </div>
                <div className="ssa-stat-row">
                  <span>Season</span>
                  <span>{seasonLabel(detail.season, detail.year)}</span>
                </div>
                <div className="ssa-stat-row">
                  <span>Status</span>
                  <span>{statusLabel(detail.status)}</span>
                </div>
                <div className="ssa-stat-row">
                  <span>Rating</span>
                  <span>★ {detail.ratingAvg.toFixed(1)} / 10</span>
                </div>
                <div className="ssa-stat-row">
                  <span>Age rating</span>
                  <span>{detail.ageRating}</span>
                </div>
                <div className="ssa-stat-row">
                  <span>Audio</span>
                  <span>{detail.audioModes.join(", ")}</span>
                </div>
                <div className="ssa-stat-row">
                  <span>Episodes</span>
                  <span>{totalEpisodes}</span>
                </div>
                {detail.altTitles.length > 0 ? (
                  <div className="ssa-stat-row">
                    <span>Also known as</span>
                    <span>{detail.altTitles.join(", ")}</span>
                  </div>
                ) : null}
              </div>
            </div>

            {detail.related.length > 0 ? (
              <div className="ssa-panel">
                <div className="ssa-panel__head">
                  <h2>More like this</h2>
                </div>
                <div className="ssa-panel__body">
                  <div className="ssa-related-list">
                    {detail.related.slice(0, 8).map((entry) => (
                      <Link key={entry.id} href={`/series/${entry.slug}`} className="ssa-related-item">
                        <img src={entry.poster} alt="" loading="lazy" />
                        <span>
                          <strong>{entry.title}</strong>
                          <small>
                            ★ {entry.ratingAvg.toFixed(1)} · {entry.year} · {entry.genres[0] ?? "Anime"}
                          </small>
                        </span>
                      </Link>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}

            <div className="ssa-banner">
              <span>
                <strong style={{ color: "var(--ssa-text)" }}>Ad-free by design.</strong> No pre-rolls, no mid-rolls, no
                trackers — just the episode.
              </span>
            </div>
          </aside>
        </div>

        {detail.related.length > 0 ? (
          <div style={{ marginTop: 10 }}>
            <CarouselRow title="Recommended for you" subtitle="Similar genres and moods">
              {detail.related.map((entry) => (
                <AnimeCard key={entry.id} anime={entry} />
              ))}
            </CarouselRow>
          </div>
        ) : null}
      </div>
    </>
  );
}
