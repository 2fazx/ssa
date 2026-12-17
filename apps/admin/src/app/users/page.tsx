"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useToast } from "@ssa/ui";
import type { AdminUserDTO } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { formatDate } from "@/lib/format";

export default function UsersPage() {
  const toast = useToast();
  const [items, setItems] = useState<AdminUserDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    api
      .adminUsers()
      .then((response) => setItems(response.items))
      .catch((cause) => {
        setError((cause as Error).message || "Could not load users");
        setItems([]);
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items ?? [];
    return (items ?? []).filter(
      (user) =>
        user.email.toLowerCase().includes(q) ||
        user.displayName.toLowerCase().includes(q) ||
        user.profiles.some((profile) => profile.name.toLowerCase().includes(q))
    );
  }, [items, query]);

  const counts = useMemo(() => {
    const admins = (items ?? []).filter((user) => user.role === "ADMIN").length;
    return { total: items?.length ?? 0, admins, viewers: (items?.length ?? 0) - admins };
  }, [items]);

  const setRole = async (user: AdminUserDTO, role: "USER" | "ADMIN") => {
    if (user.role === role) return;
    if (role === "USER" && !window.confirm(`Remove administrator access from ${user.email}?`)) return;
    setBusyId(user.id);
    try {
      await api.adminUpdateUser(user.id, { role });
      setItems((current) => (current ?? []).map((entry) => (entry.id === user.id ? { ...entry, role } : entry)));
      toast.success(`${user.email} is now ${role === "ADMIN" ? "an administrator" : "a viewer"}`);
    } catch (cause) {
      toast.error((cause as Error).message || "Could not change the role");
    } finally {
      setBusyId(null);
    }
  };

  if (error) {
    return (
      <div className="adm-panel">
        <div className="adm-empty">
          <strong>Users unavailable</strong>
          <span>{error}</span>
          <button type="button" className="adm-btn adm-btn--primary adm-btn--sm" onClick={load}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="adm-col" style={{ gap: 18 }}>
      <div className="adm-grid adm-stats" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 220px))" }}>
        <div className="adm-stat">
          <span className="adm-stat__label">Accounts</span>
          <span className="adm-stat__value">{counts.total}</span>
        </div>
        <div className="adm-stat">
          <span className="adm-stat__label">Admins</span>
          <span className="adm-stat__value">{counts.admins}</span>
        </div>
        <div className="adm-stat">
          <span className="adm-stat__label">Viewers</span>
          <span className="adm-stat__value">{counts.viewers}</span>
        </div>
      </div>

      <section className="adm-panel">
        <div className="adm-panel__head">
          <h2>Users</h2>
          <span className="adm-panel__spacer" />
          <input className="adm-input" style={{ width: 260 }} placeholder="Filter by email, name or profile…" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Filter users" />
          <button type="button" className="adm-btn adm-btn--secondary adm-btn--sm" onClick={load}>
            Refresh
          </button>
        </div>
        <div className="adm-panel__body adm-panel__body--flush">
          {items === null ? (
            <div className="adm-col" style={{ padding: 18 }}>
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="adm-skeleton" style={{ height: 48 }} />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="adm-empty">
              <strong>No users match</strong>
              <span>Try a different filter.</span>
            </div>
          ) : (
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Account</th>
                    <th>Role</th>
                    <th>Profiles</th>
                    <th className="num">Watchlist</th>
                    <th>Joined</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((user) => (
                    <tr key={user.id}>
                      <td>
                        <strong>{user.displayName}</strong>
                        <div className="adm-hint adm-mono">{user.email}</div>
                      </td>
                      <td>
                        <span className={`adm-chip ${user.role === "ADMIN" ? "adm-chip--orange" : ""}`}>{user.role}</span>
                      </td>
                      <td>
                        <div className="adm-row" style={{ gap: 4 }}>
                          {user.profiles.length === 0 ? (
                            <span className="adm-hint">none</span>
                          ) : (
                            user.profiles.map((profile) => (
                              <span key={profile.id} className="adm-chip">
                                {profile.name}
                                {profile.isKids ? " · kids" : ""}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="num">{user.watchItems}</td>
                      <td>{formatDate(user.createdAt)}</td>
                      <td style={{ textAlign: "right" }}>
                        {user.role === "ADMIN" ? (
                          <button type="button" className="adm-btn adm-btn--secondary adm-btn--sm" disabled={busyId === user.id} onClick={() => void setRole(user, "USER")}>
                            {busyId === user.id ? "Working…" : "Revoke admin"}
                          </button>
                        ) : (
                          <button type="button" className="adm-btn adm-btn--secondary adm-btn--sm" disabled={busyId === user.id} onClick={() => void setRole(user, "ADMIN")}>
                            {busyId === user.id ? "Working…" : "Make admin"}
                          </button>
                        )}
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
