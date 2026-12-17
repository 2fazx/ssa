"use client";

import { useCallback, useEffect, useState } from "react";
import { useToast } from "@ssa/ui";
import type { FeatureFlagDTO } from "@ssa/shared";
import { api } from "@/lib/client-api";

export default function FlagsPage() {
  const toast = useToast();
  const [items, setItems] = useState<FeatureFlagDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [newFlag, setNewFlag] = useState({ key: "", description: "", enabled: false });
  const [creating, setCreating] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const load = useCallback(() => {
    setError(null);
    api
      .adminFlags()
      .then((response) => {
        setItems(response.items);
        const next: Record<string, string> = {};
        for (const flag of response.items) next[flag.key] = flag.description;
        setDrafts(next);
      })
      .catch((cause) => {
        setError((cause as Error).message || "Could not load feature flags");
        setItems([]);
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const save = async (key: string, input: { enabled: boolean; description?: string }) => {
    setBusyKey(key);
    try {
      const { flag } = await api.adminSetFlag(key, input);
      setItems((current) => {
        const list = current ?? [];
        const exists = list.some((entry) => entry.key === flag.key);
        return exists ? list.map((entry) => (entry.key === flag.key ? flag : entry)) : [...list, flag];
      });
      setDrafts((current) => ({ ...current, [flag.key]: flag.description }));
      toast.success(`Flag "${flag.key}" saved`);
      return true;
    } catch (cause) {
      toast.error((cause as Error).message || "Could not save the flag");
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  const createFlag = async (event: React.FormEvent) => {
    event.preventDefault();
    const key = newFlag.key.trim();
    if (!/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/.test(key)) {
      toast.error("Keys use lowercase letters, numbers, dots, dashes or underscores");
      return;
    }
    setCreating(true);
    const ok = await save(key, { enabled: newFlag.enabled, description: newFlag.description.trim() });
    setCreating(false);
    if (ok) setNewFlag({ key: "", description: "", enabled: false });
  };

  if (error) {
    return (
      <div className="adm-panel">
        <div className="adm-empty">
          <strong>Feature flags unavailable</strong>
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
      <p className="adm-hint" style={{ fontSize: 13 }}>
        Flags let you turn product surfaces on or off without a deploy. Changes take effect immediately for every viewer.
      </p>

      <form className="adm-panel" onSubmit={createFlag} noValidate>
        <div className="adm-panel__head">
          <h2>Create or update a flag</h2>
        </div>
        <div className="adm-panel__body">
          <div className="adm-fields" style={{ gridTemplateColumns: "minmax(0, 1fr) minmax(0, 2fr) auto", alignItems: "end" }}>
            <div className="adm-field">
              <label htmlFor="flag-key">Key</label>
              <input id="flag-key" className="adm-input adm-mono" value={newFlag.key} onChange={(event) => setNewFlag({ ...newFlag, key: event.target.value })} placeholder="watch_party" />
            </div>
            <div className="adm-field">
              <label htmlFor="flag-desc">Description</label>
              <input id="flag-desc" className="adm-input" value={newFlag.description} onChange={(event) => setNewFlag({ ...newFlag, description: event.target.value })} placeholder="What this flag controls" />
            </div>
            <div className="adm-row">
              <label className="adm-row" style={{ gap: 6, cursor: "pointer", fontSize: 13 }}>
                <input type="checkbox" checked={newFlag.enabled} onChange={(event) => setNewFlag({ ...newFlag, enabled: event.target.checked })} />
                Enabled
              </label>
              <button type="submit" className="adm-btn adm-btn--primary adm-btn--sm" disabled={creating || !newFlag.key.trim()}>
                {creating ? "Saving…" : "Save flag"}
              </button>
            </div>
          </div>
        </div>
      </form>

      <section className="adm-panel">
        <div className="adm-panel__head">
          <h2>All flags</h2>
          <small>{items ? `${items.length} flag${items.length === 1 ? "" : "s"}` : "Loading…"}</small>
          <span className="adm-panel__spacer" />
          <button type="button" className="adm-btn adm-btn--secondary adm-btn--sm" onClick={load}>
            Refresh
          </button>
        </div>
        <div className="adm-panel__body adm-panel__body--flush">
          {items === null ? (
            <div className="adm-col" style={{ padding: 18 }}>
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="adm-skeleton" style={{ height: 44 }} />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="adm-empty">
              <strong>No flags yet</strong>
              <span>Create one above. The seed script normally adds a few defaults.</span>
            </div>
          ) : (
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Key</th>
                    <th>Description</th>
                    <th>Enabled</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {items.map((flag) => {
                    const draft = drafts[flag.key] ?? flag.description;
                    const busy = busyKey === flag.key;
                    return (
                      <tr key={flag.key}>
                        <td className="adm-mono" style={{ whiteSpace: "nowrap" }}>
                          {flag.key}
                        </td>
                        <td>
                          <input
                            className="adm-input"
                            value={draft}
                            aria-label={`Description for ${flag.key}`}
                            onChange={(event) => setDrafts((current) => ({ ...current, [flag.key]: event.target.value }))}
                          />
                        </td>
                        <td>
                          <label className="adm-switch">
                            <input type="checkbox" checked={flag.enabled} disabled={busy} aria-label={`Toggle ${flag.key}`} onChange={(event) => void save(flag.key, { enabled: event.target.checked, description: draft })} />
                            <span />
                          </label>
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <button type="button" className="adm-btn adm-btn--secondary adm-btn--sm" disabled={busy || draft === flag.description} onClick={() => void save(flag.key, { enabled: flag.enabled, description: draft })}>
                            {busy ? "Saving…" : "Save description"}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
