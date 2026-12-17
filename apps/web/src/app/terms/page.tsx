import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of use",
  description: "The rules for using SSA."
};

export default function TermsPage() {
  return (
    <div className="ssa-container ssa-page">
      <div className="ssa-page-head">
        <nav className="ssa-breadcrumb" aria-label="Breadcrumb">
          <Link href="/">Home</Link>
          <span aria-hidden="true">/</span>
          <span aria-current="page">Terms</span>
        </nav>
        <h1 className="ssa-page-title">Terms of use</h1>
        <p className="ssa-page-sub">Plain-language terms for using SSA.</p>
      </div>

      <div className="ssa-prose">
        <h2>Using the service</h2>
        <p>
          SSA is free to use. You may watch, make profiles, keep a watchlist, comment, download episodes for offline viewing
          within your browser, and join watch parties. You must be old enough to consent to online services in your
          jurisdiction, or use SSA with the involvement of a parent or guardian.
        </p>

        <h2>Your account</h2>
        <ul>
          <li>Keep your password confidential. You are responsible for activity on your account.</li>
          <li>Do not share your account in a way that abuses the service or violates the law.</li>
          <li>You can delete your account at any time from Account → Privacy.</li>
        </ul>

        <h2>Content and conduct</h2>
        <ul>
          <li>
            <strong>SSA Originals</strong> — titles and artwork created for this demo catalog belong to their authors.
            Demo streams are public-domain films served under their original licenses.
          </li>
          <li>
            <strong>Comments</strong> — you keep ownership of what you write, but you grant SSA permission to display it.
            Do not post harassment, hate speech, spam, doxxing, or content that infringes others&apos; rights. Comments can
            be removed from your own profiles at any time.
          </li>
          <li>
            <strong>No scraping or attacks</strong> — do not interfere with the service, probe it for vulnerabilities without
            permission, or attempt to bypass rate limits.
          </li>
        </ul>

        <h2>Third-party and external content</h2>
        <p>
          Catalog entries may be delivered by external providers in sandboxed embeds. SSA is not responsible for the
          availability or content of external services. Some titles may be unavailable in your region.
        </p>

        <h2>Disclaimers</h2>
        <p>
          SSA is provided &quot;as is&quot; without warranties of any kind. The service may be interrupted, and titles may
          change or be removed. To the extent permitted by law, SSA is not liable for indirect or consequential damages
          arising from your use of the service.
        </p>

        <h2>Changes</h2>
        <p>
          We may update these terms as the service evolves. Continued use after an update means you accept the revised terms.
          Material changes will be announced in the <Link href="/news" style={{ color: "var(--ssa-orange)", fontWeight: 700 }}>news</Link>.
        </p>
      </div>
    </div>
  );
}
