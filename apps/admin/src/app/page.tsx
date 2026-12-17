"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { AdminStatsDTO, AuditLogDTO } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { formatDateTime, formatMinutes, formatNumber, timeAgo } from "@/lib/format";

export default function DashboardPage() {
  const [stats, setStats] = useState<AdminStatsDTO | null>(null);
  const [audit, setAudit] = useState<AuditLogDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    Promise.all([api.adminStats(), api.adminAudit(12)])
      .then(([nextStats, nextAudit]) => {
        setStats(nextStats);
        setAudit(nextAudit.items);
      })
      .catch((cause) => setError((cause as Error).message || "Could not load dashboard data"));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (error) {
    return (
      <div className="adm-panel">
        <div className="adm-empty">
          <strong>Dashboard unavailable</strong>
          <span>{error}</span>
          <button type="button" className="adm-btn adm-btn--primary adm-btn--sm" onClick={load}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="adm-grid adm-stats" aria-busy="true">
        {Array.from({ length: 8 }).map((_, index) => (
          <div key={index} className="adm-skeleton" style={{ height: 106 }} />
        ))}
      </div>
    );
  }

  const cards: { label: string; value: string; hint: string; tone?: "warn" | "ok" }[] = [
    { label: "Titles", value: formatNumber(stats.anime), hint: "Published anime in the catalog" },
    { label: "Episodes", value: formatNumber(stats.episodes), hint: "Across every season" },
    { label: "Users", value: formatNumber(stats.users), hint: `${formatNumber(stats.profiles)} profiles` },
    { label: "Stream variants", value: formatNumber(stats.variants), hint: "Ready + processing sources" },
    { label: "Transcoding", value: formatNumber(stats.processing), hint: "Jobs currently processing", tone: stats.processing > 0 ? "ok" : undefined },
    { label: "Failed variants", value: formatNumber(stats.failed), hint: stats.failed > 0 ? "Needs attention" : "All clear", tone: stats.failed > 0 ? "warn" : undefined },
    { label: "Watch time", value: formatMinutes(stats.watchMinutes), hint: "Across all profiles" }
  ];
  const unique = cards;

  return (
    <div className="adm-col" style={{ gap: 22 }}>
      <div className="adm-row" style={{ justifyContent: "space-between" }}>
        <div className="adm-col" style={{ gap: 4 }}>
          <h2 style={{ fontSize: 22 }}>Overview</h2>
          <p className="adm-hint">Catalog health, user growth and recent operator activity.</p>
        </div>
        <div className="adm-row">
          <button type="button" className="adm-btn adm-btn--secondary adm-btn--sm" onClick={load}>
            Refresh
          </button>
          <Link href="/anime/new" className="adm-btn adm-btn--primary adm-btn--sm">
            New title
          </Link>
        </div>
      </div>

      <div className="adm-grid adm-stats">
        {unique.map((card) => (
          <div key={card.label} className={`adm-stat ${card.tone === "warn" ? "adm-stat--warn" : card.tone === "ok" ? "adm-stat--ok" : ""}`}>
            <span className="adm-stat__label">{card.label}</span>
            <span className="adm-stat__value">{card.value}</span>
            <span className="adm-stat__hint">{card.hint}</span>
          </div>
        ))}
      </div>

      <div className="adm-split">
        <section className="adm-panel">
          <div className="adm-panel__head">
            <h2>Recent activity</h2>
            <span className="adm-panel__spacer" />
            <Link href="/audit" className="adm-hint" style={{ color: "var(--ssa-orange)", fontWeight: 700 }}>
              Full audit log →
            </Link>
          </div>
          <div className="adm-panel__body adm-panel__body--flush">
            {audit === null ? (
              <div className="adm-empty">Loading activity…</div>
            ) : audit.length === 0 ? (
              <div className="adm-empty">
                <strong>No activity yet</strong>
                <span>Changes made from the admin console will appear here.</span>
              </div>
            ) : (
              <div className="adm-table-wrap">
                <table className="adm-table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Operator</th>
                      <th>Action</th>
                      <th>Entity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audit.map((entry) => (
                      <tr key={entry.id}>
                        <td title={formatDateTime(entry.createdAt)}>{timeAgo(entry.createdAt)}</td>
                        <td>{entry.actor ?? "system"}</td>
                        <td>
                          <span className="adm-chip adm-chip--orange">{entry.action}</span>
                        </td>
                        <td className="adm-mono">
                          {entry.entity}
                          {entry.entityId ? `#${entry.entityId}` : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        <aside className="adm-col">
          <section className="adm-panel">
            <div className="adm-panel__head">
              <h2>Quick links</h2>
            </div>
            <div className="adm-panel__body adm-col" style={{ gap: 8 }}>
              <Link href="/anime" className="adm-btn adm-btn--secondary" style={{ justifyContent: "flex-start" }}>
                Manage catalog
              </Link>
              <Link href="/media" className="adm-btn adm-btn--secondary" style={{ justifyContent: "flex-start" }}>
                Queue & upload media
              </Link>
              <Link href="/providers" className="adm-btn adm-btn--secondary" style={{ justifyContent: "flex-start" }}>
                Configure providers
              </Link>
              <Link href="/flags" className="adm-btn adm-btn--secondary" style={{ justifyContent: "flex-start" }}>
                Feature flags
              </Link>
            </div>
          </section>

          <section className="adm-panel">
            <div className="adm-panel__head">
              <h2>Accounts</h2>
            </div>
            <div className="adm-panel__body adm-col" style={{ gap: 8 }}>
              <p className="adm-hint" style={{ margin: 0 }}>
                Accounts are provisioned on the server from environment variables during seeding. There are no
                default or displayed credentials; use the admin email and password configured by your operator.
              </p>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
