import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "About SSA",
  description: "SSA is free, ad-free anime streaming. No paywall, no trackers, no interruptions — built in the open."
};

export default function AboutPage() {
  return (
    <div className="ssa-container ssa-page">
      <div className="ssa-page-head">
        <nav className="ssa-breadcrumb" aria-label="Breadcrumb">
          <Link href="/">Home</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">About</span>
        </nav>
        <h1 className="ssa-page-title">About SSA</h1>
        <p className="ssa-page-sub">Free anime. No ads. No paywall. No trackers. That is the whole business model.</p>
      </div>

      <div className="ssa-prose">
        <p>
          SSA is a streaming service built around a simple idea: watching anime should not mean sitting through four ad
          breaks, a premium upsell or a cookie banner. Every episode on SSA is free, plays without interruption, and the
          page carries no advertising scripts, analytics beacons or third-party trackers of any kind.
        </p>
        <h2>What is in the catalog</h2>
        <p>
          The demo catalog that ships with this build contains 24 SSA Originals — two seasons of twelve episodes each — with
          chapters, subtitles and English dub availability. The demo streams are public-domain short films from the Blender
          Foundation (Big Buck Bunny and Sintel), served over HLS. Every poster, banner, logo and piece of copy is original
          SSA artwork; nothing is borrowed from another streaming service.
        </p>
        <h2>How it is built</h2>
        <ul>
          <li>
            <strong>Web app</strong> — Next.js 15 and React 19, with a fully custom HLS player built on hls.js.
          </li>
          <li>
            <strong>API</strong> — Fastify 5 with Prisma 6 on PostgreSQL 16, Redis 7 for caching and queues, Meilisearch for
            instant typo-tolerant search.
          </li>
          <li>
            <strong>Worker</strong> — BullMQ jobs with FFmpeg 7 for owned-media transcoding, notifications and reminder
            delivery.
          </li>
          <li>
            <strong>Admin</strong> — a separate Next.js app mounted at <code>/admin</code> for catalog management, providers,
            users, feature flags and the audit log.
          </li>
        </ul>
        <h2>Principles</h2>
        <ul>
          <li>
            <strong>No ads, ever.</strong> The player strips ad markers and discontinuities from any stream it is handed.
          </li>
          <li>
            <strong>Your data stays yours.</strong> History and watchlists exist only to power your own experience. Account
            deletion is self-serve and immediate.
          </li>
          <li>
            <strong>Accessible by default.</strong> Keyboard controls across the player and menus, visible focus rings,
            captions you can restyle, and motion that respects reduced-motion settings.
          </li>
          <li>
            <strong>Your media, your source.</strong> Providers are pluggable: demo streams, your own S3-compatible bucket, or
            an external embed in a sandboxed iframe.
          </li>
        </ul>
        <p>
          Questions about how something works? The <Link href="/help" style={{ color: "var(--ssa-orange)", fontWeight: 700 }}>help centre</Link>{" "}
          covers playback, profiles, downloads and watch parties.
        </p>
      </div>
    </div>
  );
}
