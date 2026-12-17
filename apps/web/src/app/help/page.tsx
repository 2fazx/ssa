import Link from "next/link";
import type { Metadata } from "next";
import { Badge } from "@ssa/ui";

export const metadata: Metadata = {
  title: "Help centre",
  description: "Answers to common questions about playback, profiles, downloads and watch parties on SSA."
};

const SHORTCUTS: { keys: string; action: string }[] = [
  { keys: "Space / K", action: "Play or pause" },
  { keys: "J / L", action: "Jump back / forward 10 seconds" },
  { keys: "← / →", action: "Jump back / forward 5 seconds" },
  { keys: "↑ / ↓", action: "Volume up / down" },
  { keys: "M", action: "Mute / unmute" },
  { keys: "F", action: "Toggle fullscreen" },
  { keys: "C", action: "Cycle subtitles" },
  { keys: "P", action: "Picture-in-Picture" },
  { keys: "N", action: "Next episode" },
  { keys: "0 – 9", action: "Jump to 0% – 90% of the episode" },
  { keys: "/", action: "Open quick search anywhere on the site" },
  { keys: "Esc", action: "Close menus, search or fullscreen" }
];

const FAQ: { q: string; a: React.ReactNode }[] = [
  {
    q: "I chose the English dub but the episode is playing with subtitles. Why?",
    a: (
      <>
        Some episodes do not have a dub yet. SSA remembers your preferred audio and plays the dub whenever it exists; when an
        episode only has the original track, it falls back automatically and tells you with a note under the title. You can
        check which audio tracks a title has from the Sub / Dub badges on its series page.
      </>
    )
  },
  {
    q: "How do I pick up where I left off?",
    a: (
      <>
        Progress is saved continuously for the active profile and shows up in the Continue watching row on the home page.
        If you sign out or switch profiles, each profile keeps its own history. Replaying an episode always resumes a few
        seconds before where you stopped.
      </>
    )
  },
  {
    q: "Playback stutters or fails to start. What can I try?",
    a: (
      <>
        The player recovers from blips automatically — it retries dropped network requests and rebuilds the decoder if media
        errors happen. If it still shows an error card, press Retry, or Use lowest quality to pick the smallest stream. If
        your browser blocks autoplay, press play once; after that the episode keeps playing across the season.
      </>
    )
  },
  {
    q: "Can I watch with friends?",
    a: (
      <>
        Open an episode, press Watch party, and share the six-character room code or the invite link. The host controls
        play, pause and seeking, and every guest follows along. Everyone can chat and send reactions. Guests can resync at
        any time if they drift.
      </>
    )
  },
  {
    q: "How do offline downloads work?",
    a: (
      <>
        Press Download under the player to store the episode in your browser&apos;s private cache for 30 days. Downloads are
        listed on the Downloads page and play from there even without a connection. Removing a download deletes its cached
        data from your device immediately.
      </>
    )
  },
  {
    q: "How do kids profiles work?",
    a: (
      <>
        Mark a profile as a kids profile and choose its maximum age rating from Account → Profiles. Then browsing, search
        and the schedule only show titles within that rating. Add a four-digit PIN to stop kids from switching back to a
        standard profile; the PIN is required whenever someone picks that profile.
      </>
    )
  },
  {
    q: "Why do I see no ads at all?",
    a: (
      <>
        Because there are none. SSA does not run pre-rolls, mid-rolls or banner ads, and the player strips ad markers from
        streams it receives. There is no premium tier and nothing is gated behind a paywall.
      </>
    )
  },
  {
    q: "What happens to my data if I delete my account?",
    a: (
      <>
        Everything goes: profiles, history, watchlist, ratings, comments, notifications and session records. Deletion is
        immediate and cannot be undone. See the <Link href="/privacy" style={{ color: "var(--ssa-orange)", fontWeight: 700 }}>privacy policy</Link> for details.
      </>
    )
  }
];

export default function HelpPage() {
  return (
    <div className="ssa-container ssa-page">
      <div className="ssa-page-head">
        <nav className="ssa-breadcrumb" aria-label="Breadcrumb">
          <Link href="/">Home</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">Help</span>
        </nav>
        <h1 className="ssa-page-title">Help centre</h1>
        <p className="ssa-page-sub">Everything about the player, audio tracks, profiles, downloads and watch parties.</p>
      </div>

      <div className="ssa-detail__body" style={{ gridTemplateColumns: "minmax(0, 1fr) 340px", paddingTop: 0 }}>
        <div className="ssa-stack" style={{ gap: 12 }}>
          <h2 style={{ fontSize: 22 }}>Frequently asked questions</h2>
          {FAQ.map((entry) => (
            <details key={entry.q} className="ssa-panel" style={{ padding: "0 16px" }}>
              <summary style={{ cursor: "pointer", padding: "16px 0", fontWeight: 800, fontSize: 15, listStyle: "none" }}>
                {entry.q}
              </summary>
              <p style={{ padding: "0 0 16px", color: "#d6d6d6", fontSize: 14, lineHeight: 1.6 }}>{entry.a}</p>
            </details>
          ))}
        </div>

        <aside className="ssa-detail__side">
          <div className="ssa-panel">
            <div className="ssa-panel__head">
              <h2>Keyboard shortcuts</h2>
            </div>
            <div className="ssa-panel__body ssa-stack ssa-stack--sm">
              {SHORTCUTS.map((entry) => (
                <div key={entry.keys} className="ssa-shortcut">
                  <span>{entry.action}</span>
                  <kbd>{entry.keys}</kbd>
                </div>
              ))}
            </div>
          </div>

          <div className="ssa-panel">
            <div className="ssa-panel__head">
              <h2>Good to know</h2>
            </div>
            <div className="ssa-panel__body ssa-stack ssa-stack--sm">
              <div className="ssa-inline" style={{ gap: 6 }}>
                <Badge tone="sub">SUB</Badge>
                <span className="ssa-hint">Original audio with subtitles</span>
              </div>
              <div className="ssa-inline" style={{ gap: 6 }}>
                <Badge tone="dub">DUB</Badge>
                <span className="ssa-hint">English dub available</span>
              </div>
              <div className="ssa-inline" style={{ gap: 6 }}>
                <Badge tone="filler">Filler</Badge>
                <span className="ssa-hint">Episode skips the main story — hide them on the series page</span>
              </div>
              <div className="ssa-inline" style={{ gap: 6 }}>
                <Badge tone="neutral">Arc</Badge>
                <span className="ssa-hint">Story arc the episode belongs to</span>
              </div>
            </div>
          </div>

          <div className="ssa-banner">
            <span>
              Still stuck? Ask in the{" "}
              <a href="https://discord.gg/ojailbreaks" style={{ color: "var(--ssa-orange)", fontWeight: 700 }}>
                SSA Discord
              </a>
              .
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
