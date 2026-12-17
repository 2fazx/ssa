"use client";

import { useCallback, useEffect, useState } from "react";
import type { AuditLogDTO } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { formatDateTime } from "@/lib/format";

const LIMITS = [50, 100, 200];

export default function AuditPage() {
  const [items, setItems] = useState<AuditLogDTO[] | null>(null);
  const [limit, setLimit] = useState(100);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");

  const load = useCallback(() => {
    setError(null);
    api
      .adminAudit(limit)
      .then((response) => setItems(response.items))
      .catch((cause) => {
        setError((cause as Error).message || "Could not load the audit log");
        setItems([]);
      });
  }, [limit]);

  useEffect(() => {
    load();
  }, [load]);

  const query = filter.trim().toLowerCase();
  const visible = (items ?? []).filter((entry) => {
    if (!query) return true;
    return (
      entry.action.toLowerCase().includes(query) ||
      entry.entity.toLowerCase().includes(query) ||
      (entry.actor ?? "").toLowerCase().includes(query) ||
      (entry.entityId ?? "").toLowerCase().includes(query)
    );
  });

  return (
    <div className="adm-col" style={{ gap: 18 }}>
      <section className="adm-panel">
        <div className="adm-panel__head">
          <h2>Recorded activity</h2>
          <small>Every catalog, provider, flag and role change made from this console.</small>
          <span className="adm-panel__spacer" />
          <input className="adm-input" style={{ width: 220 }} placeholder="Filter action, entity, operator…" value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Filter audit log" />
          <select
            className="adm-select"
            style={{ width: "auto" }}
            value={limit}
            onChange={(event) => setLimit(Number(event.target.value))}
            aria-label="Entries to load"
          >
            {LIMITS.map((value) => (
              <option key={value} value={value}>
                Last {value}
              </option>
            ))}
          </select>
          <button type="button" className="adm-btn adm-btn--secondary adm-btn--sm" onClick={load}>
            Refresh
          </button>
        </div>
        <div className="adm-panel__body adm-panel__body--flush">
          {error ? (
            <div className="adm-empty">
              <strong>Audit log unavailable</strong>
              <span>{error}</span>
              <button type="button" className="adm-btn adm-btn--primary adm-btn--sm" onClick={load}>
                Try again
              </button>
            </div>
          ) : items === null ? (
            <div className="adm-col" style={{ padding: 18 }}>
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="adm-skeleton" style={{ height: 40 }} />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <div className="adm-empty">
              <strong>{items.length === 0 ? "No activity yet" : "Nothing matches that filter"}</strong>
              <span>{items.length === 0 ? "Operator actions will be recorded here." : "Try a broader phrase."}</span>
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
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((entry) => (
                    <tr key={entry.id}>
                      <td style={{ whiteSpace: "nowrap" }}>{formatDateTime(entry.createdAt)}</td>
                      <td>{entry.actor ?? "system"}</td>
                      <td>
                        <span className="adm-chip adm-chip--orange">{entry.action}</span>
                      </td>
                      <td className="adm-mono">
                        {entry.entity}
                        {entry.entityId ? `#${entry.entityId}` : ""}
                      </td>
                      <td className="adm-mono" style={{ maxWidth: 420, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={JSON.stringify(entry.meta)}>
                        {Object.keys(entry.meta).length === 0 ? "—" : JSON.stringify(entry.meta)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
