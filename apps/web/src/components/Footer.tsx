import Link from "next/link";

const COLUMNS = [
  {
    title: "Browse",
    links: [
      { label: "All anime", href: "/browse" },
      { label: "Simulcasts", href: "/browse?status=AIRING" },
      { label: "Top rated", href: "/browse?sort=rating" },
      { label: "Newest", href: "/browse?sort=newest" },
      { label: "Genres", href: "/browse" }
    ]
  },
  {
    title: "Your SSA",
    links: [
      { label: "Watchlist", href: "/watchlist" },
      { label: "Continue watching", href: "/" },
      { label: "Downloads", href: "/downloads" },
      { label: "Account", href: "/account" },
      { label: "Profiles", href: "/account?tab=profiles" }
    ]
  },
  {
    title: "Explore",
    links: [
      { label: "Schedule", href: "/schedule" },
      { label: "News", href: "/news" },
      { label: "Watch party", href: "/watch-party" },
      { label: "Search", href: "/search" }
    ]
  },
  {
    title: "SSA",
    links: [
      { label: "About SSA", href: "/about" },
      { label: "Privacy", href: "/privacy" },
      { label: "Terms", href: "/terms" },
      { label: "Help", href: "/help" }
    ]
  }
];

export function Footer() {
  return (
    <footer className="ssa-footer">
      <div className="ssa-container">
        <div className="ssa-footer__top">
          <div className="ssa-footer__brand">
            <span className="ssa-logo-mark">SSA</span>
            <p>Free anime. No ads. No paywall. Yours.</p>
          </div>
          <div className="ssa-footer__columns">
            {COLUMNS.map((column) => (
              <div key={column.title} className="ssa-footer__column">
                <h2>{column.title}</h2>
                <ul>
                  {column.links.map((link) => (
                    <li key={link.label}>
                      <Link href={link.href}>{link.label}</Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <div className="ssa-footer__bottom">
          <div className="ssa-footer__legal">
            <span>© {new Date().getFullYear()} SSA</span>
            <span>No ads. No trackers. No account required to watch.</span>
          </div>
          <label className="ssa-footer__lang">
            <span className="ssa-sr-only">Language</span>
            <select defaultValue="en" aria-label="Interface language">
              <option value="en">English</option>
              <option value="es">Español</option>
              <option value="fr">Français</option>
              <option value="de">Deutsch</option>
              <option value="pt">Português</option>
            </select>
          </label>
          <span className="ssa-footer__made">Made with SSA</span>
        </div>
      </div>
    </footer>
  );
}
