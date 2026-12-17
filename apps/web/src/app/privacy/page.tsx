import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: "What SSA stores, why, and what it never does with your data."
};

export default function PrivacyPage() {
  return (
    <div className="ssa-container ssa-page">
      <div className="ssa-page-head">
        <nav className="ssa-breadcrumb" aria-label="Breadcrumb">
          <Link href="/">Home</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">Privacy</span>
        </nav>
        <h1 className="ssa-page-title">Privacy policy</h1>
        <p className="ssa-page-sub">Short version: we store only what you give us to run your account, and we never sell or share it.</p>
      </div>

      <div className="ssa-prose">
        <h2>What we store</h2>
        <ul>
          <li>
            <strong>Account</strong> — email address, display name, a salted Argon2id password hash, theme and
            notification preferences.
          </li>
          <li>
            <strong>Profiles</strong> — profile names, chosen avatar, kids-mode flag, optional PIN hash.
          </li>
          <li>
            <strong>Activity</strong> — watch progress, watchlist, ratings, comments, reminders and notifications tied to
            your profiles.
          </li>
          <li>
            <strong>Sessions</strong> — a signed session cookie (<code>ssa_token</code>), plus device session records with
            user agent, IP address and last-used time so you can sign devices out from Account → Devices.
          </li>
        </ul>

        <h2>What we do not do</h2>
        <ul>
          <li>No advertising, no ad networks, no ad identifiers.</li>
          <li>No third-party analytics, pixels, session replay or fingerprinting scripts.</li>
          <li>No selling, renting or sharing of personal data with data brokers.</li>
          <li>No tracking across other websites.</li>
        </ul>

        <h2>Cookies and local storage</h2>
        <p>
          SSA sets one essential cookie for authentication. Your browser&apos;s local storage keeps interface preferences
          (theme, player settings, the active profile) and the list of offline downloads. Offline video segments live in Cache
          Storage on your device and are never uploaded.
        </p>

        <h2>Streaming and external providers</h2>
        <p>
          Stream URLs served by SSA are signed and expire after two hours. When an episode comes from an external provider,
          it runs in a sandboxed iframe with an isolated origin and a <code>no-referrer</code> policy. Those providers may
          receive standard request information such as your IP address when your browser loads their embed.
        </p>

        <h2>Push notifications</h2>
        <p>
          Push notifications are optional and only enabled if you turn them on. The endpoint and keys your browser issues are
          stored to deliver the notifications you asked for, and removed when you disable push.
        </p>

        <h2>Retention and deletion</h2>
        <p>
          Data stays while your account exists. You can delete your account and all associated data at any time from
          Account → Privacy; deletion is immediate and cannot be undone. Session records expire automatically.
        </p>

        <h2>Contact</h2>
        <p>
          Privacy questions can be raised through the <Link href="/help" style={{ color: "var(--ssa-orange)", fontWeight: 700 }}>help centre</Link>{" "}
          or your deployment&apos;s administrator.
        </p>
      </div>
    </div>
  );
}
