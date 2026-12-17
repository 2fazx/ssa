"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useSession } from "@/lib/session";
import { useUi } from "@/store/ui";
import { avatarSrc } from "@/lib/format";
import { BookmarkIcon, CalendarIcon, GridIcon, HomeIcon, LogoutIcon, MenuIcon, NewsIcon, SearchIcon, SettingsIcon, UserIcon } from "./icons";
import { SearchOverlay } from "./SearchOverlay";

const NAV = [
  { href: "/browse", label: "Browse", icon: GridIcon },
  { href: "/browse?status=AIRING", label: "Simulcasts", icon: CalendarIcon },
  { href: "/schedule", label: "Schedule", icon: CalendarIcon },
  { href: "/news", label: "News", icon: NewsIcon }
];

const MOBILE_NAV = [
  { href: "/", label: "Home", icon: HomeIcon },
  { href: "/browse", label: "Browse", icon: GridIcon },
  { href: "/watchlist", label: "Watchlist", icon: BookmarkIcon },
  { href: "/account", label: "Account", icon: UserIcon }
];

export function Header() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, profile, profiles, signOut, setActiveProfile } = useSession();
  const openSearch = useUi((state) => state.openSearch);
  const mobileNavOpen = useUi((state) => state.mobileNavOpen);
  const toggleMobileNav = useUi((state) => state.toggleMobileNav);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setMenuOpen(false);
    toggleMobileNav(false);
  }, [pathname, toggleMobileNav]);

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (event.key === "/" && !typing) {
        event.preventDefault();
        openSearch();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openSearch]);

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href.split("?")[0]!));

  return (
    <>
      <a className="ssa-skip-link" href="#main">
        Skip to content
      </a>
      <header className={`ssa-header ${scrolled ? "is-scrolled" : ""}`}>
        <div className="ssa-header__inner">
          <button
            type="button"
            className="ssa-header__burger"
            aria-label="Open menu"
            aria-expanded={mobileNavOpen}
            onClick={() => toggleMobileNav()}
          >
            <MenuIcon size={22} />
          </button>

          <Link href="/" className="ssa-logo" aria-label="SSA home">
            <span className="ssa-logo-mark">SSA</span>
            <span className="ssa-logo-word">SSA</span>
          </Link>

          <nav className="ssa-header__nav" aria-label="Primary">
            {NAV.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                className={`ssa-header__link ${isActive(item.href) ? "is-active" : ""}`}
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="ssa-header__actions">
            <button type="button" className="ssa-header__icon" onClick={openSearch} aria-label="Search (press /)">
              <SearchIcon size={20} />
            </button>
            <Link href={user ? "/watchlist" : "/login?next=/watchlist"} className="ssa-header__icon" aria-label="Watchlist">
              <BookmarkIcon size={20} />
            </Link>
            {user ? (
              <div className="ssa-account" ref={menuRef}>
                <button
                  type="button"
                  className="ssa-account__trigger"
                  onClick={() => setMenuOpen((open) => !open)}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-label="Account menu"
                >
                  <img src={avatarSrc(profile?.avatar ?? user.profiles[0]?.avatar ?? "avatar-1")} alt="" width={34} height={34} />
                </button>
                {menuOpen ? (
                  <div className="ssa-account__menu" role="menu">
                    <div className="ssa-account__head">
                      <img src={avatarSrc(profile?.avatar ?? "avatar-1")} alt="" width={40} height={40} />
                      <div>
                        <strong>{profile?.name ?? user.displayName}</strong>
                        <small>{user.email}</small>
                      </div>
                    </div>
                    {profiles.length > 1 ? (
                      <div className="ssa-account__profiles">
                        <span className="ssa-account__label">Switch profile</span>
                        {profiles
                          .filter((entry) => entry.id !== profile?.id)
                          .map((entry) => (
                            <button
                              key={entry.id}
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setActiveProfile(entry.id);
                                setMenuOpen(false);
                                router.refresh();
                              }}
                            >
                              <img src={avatarSrc(entry.avatar)} alt="" width={24} height={24} />
                              {entry.name}
                            </button>
                          ))}
                      </div>
                    ) : null}
                    <div className="ssa-account__links">
                      <Link href="/account" role="menuitem">
                        <SettingsIcon size={16} /> Account settings
                      </Link>
                      <Link href="/watchlist" role="menuitem">
                        <BookmarkIcon size={16} /> Watchlist
                      </Link>
                      <Link href="/account?tab=playback" role="menuitem">
                        <GridIcon size={16} /> Playback settings
                      </Link>
                      <Link href="/downloads" role="menuitem">
                        <CalendarIcon size={16} /> Downloads
                      </Link>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={async () => {
                          setMenuOpen(false);
                          await signOut();
                          router.push("/");
                          router.refresh();
                        }}
                      >
                        <LogoutIcon size={16} /> Sign out
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <Link href="/login" className="ssa-btn ssa-btn--primary ssa-btn--sm ssa-header__signin">
                Sign in
              </Link>
            )}
          </div>
        </div>
      </header>

      {mobileNavOpen ? (
        <div className="ssa-mobile-drawer" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="ssa-mobile-drawer__panel">
            <div className="ssa-mobile-drawer__head">
              <span className="ssa-logo-mark">SSA</span>
              <button type="button" className="ssa-header__icon" aria-label="Close menu" onClick={() => toggleMobileNav(false)}>
                ×
              </button>
            </div>
            <nav aria-label="Mobile">
              {MOBILE_NAV.map((item) => (
                <Link key={item.label} href={item.href} className="ssa-mobile-drawer__link">
                  <item.icon size={20} /> {item.label}
                </Link>
              ))}
              {NAV.map((item) => (
                <Link key={item.label} href={item.href} className="ssa-mobile-drawer__link">
                  <item.icon size={20} /> {item.label}
                </Link>
              ))}
            </nav>
            {!user ? (
              <Link href="/login" className="ssa-btn ssa-btn--primary" style={{ marginTop: 16 }}>
                Sign in
              </Link>
            ) : null}
          </div>
          <button type="button" className="ssa-mobile-drawer__scrim" aria-label="Close menu" onClick={() => toggleMobileNav(false)} />
        </div>
      ) : null}

      <SearchOverlay />
    </>
  );
}
