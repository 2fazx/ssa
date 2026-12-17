import Link from "next/link";
import type { HomeRowsDTO } from "@ssa/shared";
import { serverClient } from "@/lib/api";
import { HeroSlider } from "@/components/HeroSlider";
import { Row } from "@/components/Row";
import { ContinueWatchingRow } from "@/components/ContinueWatchingRow";
import { EmptyState } from "@ssa/ui";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  let rows: HomeRowsDTO | null = null;
  let error: string | null = null;
  try {
    const client = await serverClient();
    rows = await client.homeRows();
  } catch (cause) {
    error = (cause as Error).message || "The catalog is not reachable";
  }

  if (!rows) {
    return (
      <div className="ssa-container ssa-page">
        <EmptyState
          title="The catalog is waking up"
          body={`SSA could not load the home rows right now (${error ?? "API offline"}). The API container may still be starting — try again in a few seconds.`}
          action={
            <Link href="/" className="ssa-btn ssa-btn--primary">
              Try again
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <>
      <HeroSlider items={rows.hero} />
      <div className="ssa-home-rows">
        <ContinueWatchingRow />
        <Row title="Popular on SSA" subtitle="What everyone is watching right now" items={rows.popular} seeAllHref="/browse?sort=popular" />
        <Row title="New on SSA" subtitle="Freshly added to the catalog" items={rows.newOnSsa} seeAllHref="/browse?sort=newest" />
        {rows.simulcast.length > 0 ? (
          <Row title="Simulcast Season" subtitle="Airing this season, updated weekly" items={rows.simulcast} seeAllHref="/browse?status=AIRING" />
        ) : null}
        <Row title="Top rated" subtitle="The highest-scored titles on SSA" items={rows.topRated} seeAllHref="/browse?sort=rating" />
        <section className="ssa-container" style={{ paddingTop: 28, paddingBottom: 8 }}>
          <div className="ssa-row__head" style={{ marginBottom: 12 }}>
            <h2 className="ssa-row__title">Browse by genre</h2>
          </div>
          <div className="ssa-chip-row">
            {rows.genres.map((genre) => (
              <Link key={genre.id} href={`/browse?genres=${encodeURIComponent(genre.slug)}`} className="ssa-chip">
                {genre.name}
              </Link>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
