import Link from "next/link";
import type { Metadata } from "next";
import { Badge } from "@ssa/ui";

export const metadata: Metadata = {
  title: "News",
  description: "SSA announcements, season previews and release notes. Free, ad-free anime — no paywall, no trackers."
};

interface NewsItem {
  slug: string;
  category: string;
  date: string;
  title: string;
  excerpt: string;
  art: string;
  seriesSlug?: string;
  body: string[];
}

const NEWS: NewsItem[] = [
  {
    slug: "winter-simulcast-lineup",
    category: "Simulcast",
    date: "2026-12-12",
    title: "The Winter 2026 simulcast lineup is here",
    excerpt: "Eight SSA Originals return this season, led by the two-part finale of Blade of the Lantern and the series debut of Ghost Frequency.",
    art: "/demo-art/neon-skyline/banner.svg",
    seriesSlug: "neon-skyline",
    body: [
      "Winter 2026 brings eight SSA Originals back to the schedule, all airing weekly on the same day as their home broadcast. Every episode lands on SSA within an hour of its airing — no delay, no premium tier, no ad break.",
      "Headlining the season is Blade of the Lantern: The Long Night, the two-part finale of the studio's samurai-fantasy saga. Ghost Frequency, a paranoid techno-thriller about a late-night radio host who starts receiving tomorrow's news, makes its series debut alongside returning favorites Neon Skyline, Tides of Aster and Kitchen of Stars.",
      "Set a reminder on the schedule page for any title and we'll send a push notification the moment a new episode is live. Everything on SSA is free to watch, with no ads and no trackers anywhere on the site."
    ]
  },
  {
    slug: "watch-parties-out-of-beta",
    category: "Product",
    date: "2026-12-05",
    title: "Watch parties are out of beta",
    excerpt: "Open any episode, hit Watch party, share the six-character code, and everyone stays in sync with chat and reactions.",
    art: "/demo-art/moonlit-synthwave/banner.svg",
    seriesSlug: "moonlit-synthwave",
    body: [
      "Watch parties let you binge an episode with friends in perfect sync. The host controls play, pause and seeking; everyone else follows automatically. If someone drifts, a single resync button snaps them back to the host's position.",
      "Each room has live chat and a row of quick reactions that float across the video. Rooms are private by code and vanish once the host ends them.",
      "To start one, open any episode and press Watch party. To join, head to /watch-party and enter the code your host sent you. No accounts are needed on the host's side beyond their own."
    ]
  },
  {
    slug: "offline-downloads",
    category: "Product",
    date: "2026-11-21",
    title: "Offline viewing arrives on the web app",
    excerpt: "Save episodes for up to 30 days straight from the player. Downloads are stored locally in your browser — nothing is uploaded.",
    art: "/demo-art/starlight-delivery/banner.svg",
    seriesSlug: "starlight-delivery",
    body: [
      "Press Download under any episode and SSA stores the stream segments in your browser's private cache so you can watch without a connection. Downloaded titles stay available for 30 days and appear under the Downloads page.",
      "Everything is stored on your device — nothing is uploaded and no viewing statistics leave the browser. Downloads require a signed-in account and are available in every browser that supports the Cache API and service workers.",
      "To free up space, remove any download from the Downloads page. Removing a download deletes its cached segments immediately."
    ]
  },
  {
    slug: "profiles-and-kids-mode",
    category: "Product",
    date: "2026-11-08",
    title: "Profiles, kids mode and per-profile watchlists",
    excerpt: "Up to five profiles per account, each with its own avatar, watchlist, history and optional PIN. Kids profiles only see age-appropriate titles.",
    art: "/demo-art/pepper-and-the-dragon/banner.svg",
    seriesSlug: "pepper-and-the-dragon",
    body: [
      "When you sign in, SSA asks who's watching. Each profile keeps its own watchlist, continue-watching row, ratings and comments, so the account stays personal even when it is shared.",
      "Mark a profile as a kids profile and the catalog, search results and schedule automatically hide anything above the age rating you choose. Add an optional four-digit PIN to stop kids from switching back to an adult profile.",
      "Manage profiles from Account → Profiles. You can add, edit, change the avatar, set or clear a PIN, or delete profiles at any time."
    ]
  },
  {
    slug: "release-notes-1-0",
    category: "Release",
    date: "2026-10-30",
    title: "SSA 1.0 release notes",
    excerpt: "A complete, ad-free streaming platform: catalog, custom HLS player, watch parties, schedule, kids profiles and an admin suite.",
    art: "/demo-art/blade-of-the-lantern/banner.svg",
    seriesSlug: "blade-of-the-lantern",
    body: [
      "SSA 1.0 is the first complete release. The catalog ships with 24 SSA Originals, each with two seasons of twelve episodes, chapters, subtitles and English dub availability.",
      "The custom HLS player includes quality selection with a data-saver cap, playback speed, subtitle styling, skip intro and credits, next-episode countdown, resume, Picture-in-Picture, fullscreen, keyboard shortcuts, touch gestures, screen wake lock and automatic recovery from network or decode errors.",
      "Under the hood the monorepo ships a Fastify API, a BullMQ worker with FFmpeg transcode presets, a Postgres schema managed by Prisma, Meilisearch for instant search, Redis for queues and sessions, S3-compatible storage for owned media, and a separate admin app."
    ]
  }
];

export default function NewsPage() {
  const [featured, ...rest] = NEWS;
  return (
    <div className="ssa-container ssa-page">
      <div className="ssa-page-head">
        <nav className="ssa-breadcrumb" aria-label="Breadcrumb">
          <Link href="/">Home</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">News</span>
        </nav>
        <h1 className="ssa-page-title">News &amp; announcements</h1>
        <p className="ssa-page-sub">Simulcast announcements, product updates and release notes from the SSA team.</p>
      </div>

      {featured ? (
        <article className="ssa-panel" style={{ marginBottom: 26, overflow: "hidden" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }}>
            <div style={{ minHeight: 240, background: "var(--ssa-elevated)" }}>
              <img src={featured.art} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
            </div>
            <div style={{ padding: 26, display: "grid", gap: 12, alignContent: "center" }}>
              <div className="ssa-inline" style={{ gap: 8 }}>
                <Badge tone="new">{featured.category}</Badge>
                <time className="ssa-hint" dateTime={featured.date}>
                  {new Date(featured.date).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}
                </time>
              </div>
              <h2 style={{ fontSize: "clamp(22px, 3vw, 32px)", lineHeight: 1.15 }}>{featured.title}</h2>
              <p style={{ color: "var(--ssa-text-dim)", fontSize: 15 }}>{featured.excerpt}</p>
              <div className="ssa-stack ssa-stack--sm" style={{ color: "#d8d8d8", fontSize: 14 }}>
                {featured.body.map((paragraph) => (
                  <p key={paragraph.slice(0, 24)}>{paragraph}</p>
                ))}
              </div>
              {featured.seriesSlug ? (
                <Link href={`/series/${featured.seriesSlug}`} className="ssa-btn ssa-btn--primary ssa-btn--sm" style={{ justifySelf: "start", marginTop: 6 }}>
                  Watch Neon Skyline
                </Link>
              ) : null}
            </div>
          </div>
        </article>
      ) : null}

      <div className="ssa-news-grid">
        {rest.map((item) => (
          <article key={item.slug} id={item.slug} className="ssa-news-card">
            <div className="ssa-news-card__art">
              <img src={item.art} alt="" loading="lazy" />
            </div>
            <div className="ssa-news-card__body">
              <div className="meta">
                <Badge tone="neutral">{item.category}</Badge>
                <time dateTime={item.date}>
                  {new Date(item.date).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}
                </time>
              </div>
              <h2>{item.title}</h2>
              <p>{item.excerpt}</p>
              <details>
                <summary className="more" style={{ cursor: "pointer" }}>
                  Read more
                </summary>
                <div className="ssa-stack ssa-stack--sm" style={{ marginTop: 10, color: "#d0d0d0", fontSize: 14 }}>
                  {item.body.map((paragraph) => (
                    <p key={paragraph.slice(0, 24)}>{paragraph}</p>
                  ))}
                </div>
              </details>
              {item.seriesSlug ? (
                <Link href={`/series/${item.seriesSlug}`} className="more">
                  Related series →
                </Link>
              ) : null}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
