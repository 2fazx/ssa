"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { AdminLoginForm } from "./AdminLoginForm";
import { useAdminSession } from "@/lib/session";

const NAV = [
  { href: "/", label: "Dashboard", group: "Overview" },
  { href: "/anime", label: "Anime catalog", group: "Catalog" },
  { href: "/media", label: "Media & transcodes", group: "Catalog" },
  { href: "/providers", label: "Providers", group: "Catalog" },
  { href: "/users", label: "Users", group: "Operations" },
  { href: "/flags", label: "Feature flags", group: "Operations" },
  { href: "/audit", label: "Audit log", group: "Operations" }
];

const GROUPS = ["Overview", "Catalog", "Operations"];

function isActive(pathname: string, href: string): boolean {
  const clean = pathname.replace(/^\/admin/, "") || "/";
  if (href === "/") return clean === "/";
  return clean === href || clean.startsWith(`${href}/`);
}

export function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, error, signOut } = useAdminSession();
  const isLogin = (pathname ?? "").replace(/^\/admin/, "") === "/login";

  useEffect(() => {
    if (!loading && !user && !isLogin) router.replace("/login");
    if (!loading && user && isLogin) router.replace("/");
  }, [loading, user, isLogin, router]);

  if (isLogin) {
    if (loading) return null;
    if (user) return null;
    return <AdminLoginForm />;
  }

  if (loading) {
    return (
      <div className="adm-login" aria-busy="true">
        <div className="adm-col" style={{ justifyItems: "center", gap: 12 }}>
          <div className="adm-brand__mark">SSA</div>
          <p className="adm-hint">Checking your session…</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AdminLoginForm initialError={error} />;
  }

  const current = NAV.find((entry) => isActive(pathname ?? "/", entry.href));
  const title = current?.label ?? "Admin";

  return (
    <div className="adm-shell">
      <aside className="adm-side">
        <div className="adm-brand">
          <span className="adm-brand__mark" aria-hidden="true">
            SSA
          </span>
          <span>
            Admin
            <small>Operations console</small>
          </span>
        </div>
        {GROUPS.map((group) => (
          <div key={group}>
            <div className="adm-nav-label">{group}</div>
            <nav className="adm-nav" aria-label={`${group} links`}>
              {NAV.filter((entry) => entry.group === group).map((entry) => (
                <Link key={entry.href} href={entry.href} className={isActive(pathname ?? "/", entry.href) ? "is-active" : ""}>
                  {entry.label}
                </Link>
              ))}
            </nav>
          </div>
        ))}
        <div className="adm-side__foot">
          <div className="adm-side__user">
            <span className="adm-side__user-badge" aria-hidden="true">
              {(user.displayName || user.email).slice(0, 1).toUpperCase()}
            </span>
            <span className="adm-side__user-copy">
              <strong>{user.displayName}</strong>
              <small>{user.email}</small>
            </span>
          </div>
          <nav className="adm-nav">
            <button
              type="button"
              onClick={() => {
                void signOut().then(() => router.replace("/login"));
              }}
            >
              Sign out
            </button>
          </nav>
        </div>
      </aside>

      <div className="adm-main">
        <header className="adm-topbar">
          <h1>{title}</h1>
          <span className="adm-topbar__spacer" />
          <a href="/" className="adm-topbar__link" target="_blank" rel="noreferrer">
            Open viewer app ↗
          </a>
        </header>
        <main className="adm-content">{children}</main>
      </div>
    </div>
  );
}
