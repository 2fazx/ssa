"use client";

import { useCallback, useEffect, useState } from "react";
import { useToast } from "@ssa/ui";
import type { ProviderInfoDTO } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { formatDateTime, timeAgo } from "@/lib/format";

const KIND_COPY: Record<ProviderInfoDTO["kind"], string> = {
  DEMO: "Public-domain Blender HLS streams used by the seeded catalog.",
  OWNED_MEDIA: "HLS output produced by the worker from your own S3/MinIO uploads.",
  EXTERNAL: "Third-party embeds or signed URLs. Always rendered in a sandboxed iframe."
};

export default function ProvidersPage() {
  const toast = useToast();
  const [items, setItems] = useState<ProviderInfoDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, { label: string; config: string }>>({});

  const load = useCallback(() => {
    setError(null);
    api
      .adminProviders()
      .then((response) => {
        setItems(response.items);
        const next: Record<string, { label: string; config: string }> = {};
        for (const provider of response.items) {
          next[provider.id] = { label: provider.label, config: JSON.stringify(provider.config ?? {}, null, 2) };
        }
        setDrafts(next);
      })
      .catch((cause) => {
        setError((cause as Error).message || "Could not load providers");
        setItems([]);
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const patch = async (provider: ProviderInfoDTO, input: Record<string, unknown>) => {
    setBusyId(provider.id);
    try {
      const { provider: updated } = await api.adminUpdateProvider(provider.id, input);
      setItems((current) => (current ?? []).map((entry) => (entry.id === updated.id ? updated : entry)));
      setDrafts((current) => ({
        ...current,
        [updated.id]: { label: updated.label, config: JSON.stringify(updated.config ?? {}, null, 2) }
      }));
      toast.success("Provider updated");
    } catch (cause) {
      toast.error((cause as Error).message || "Could not update the provider");
    } finally {
      setBusyId(null);
    }
  };

  const saveDraft = async (provider: ProviderInfoDTO) => {
    const draft = drafts[provider.id];
    if (!draft) return;
    let config: unknown;
    try {
      config = JSON.parse(draft.config || "{}");
    } catch {
      toast.error("Config must be valid JSON");
      return;
    }
    if (typeof config !== "object" || config === null || Array.isArray(config)) {
      toast.error("Config must be a JSON object");
      return;
    }
    if (!draft.label.trim()) {
      toast.error("Label cannot be empty");
      return;
    }
    await patch(provider, { label: draft.label.trim(), config });
  };

  const check = async (provider: ProviderInfoDTO) => {
    setBusyId(provider.id);
    try {
      const { provider: updated } = await api.adminCheckProvider(provider.id);
      setItems((current) => (current ?? []).map((entry) => (entry.id === updated.id ? updated : entry)));
      if (updated.healthy) toast.success(`${updated.label} responded`);
      else toast.error(`${updated.label} did not respond to the health check`);
    } catch (cause) {
      toast.error((cause as Error).message || "Health check failed");
    } finally {
      setBusyId(null);
    }
  };

  if (error) {
    return (
      <div className="adm-panel">
        <div className="adm-empty">
          <strong>Providers unavailable</strong>
          <span>{error}</span>
          <button type="button" className="adm-btn adm-btn--primary adm-btn--sm" onClick={load}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (items === null) {
    return (
      <div className="adm-col" aria-busy="true">
        {Array.from({ length: 3 }).map((_, index) => (
          <div key={index} className="adm-skeleton" style={{ height: 220 }} />
        ))}
      </div>
    );
  }

  return (
    <div className="adm-col" style={{ gap: 18 }}>
      <p className="adm-hint" style={{ fontSize: 13 }}>
        Providers resolve stream sources for episodes. Demo is always safe to leave on; Owned media serves your uploads; External
        providers are wrapped in a sandboxed iframe on watch pages.
      </p>
      {items.map((provider) => {
        const draft = drafts[provider.id] ?? { label: provider.label, config: "{}" };
        const busy = busyId === provider.id;
        return (
          <section key={provider.id} className="adm-panel">
            <div className="adm-panel__head">
              <h2>{provider.label}</h2>
              <code className="adm-mono adm-hint">{provider.id}</code>
              <span className={`adm-chip ${provider.kind === "DEMO" ? "adm-chip--orange" : provider.kind === "OWNED_MEDIA" ? "adm-chip--green" : "adm-chip--blue"}`}>{provider.kind}</span>
              <span className={`adm-chip ${provider.healthy ? "adm-chip--green" : "adm-chip--red"}`}>{provider.healthy ? "Healthy" : "Unverified"}</span>
              <span className="adm-panel__spacer" />
              <span className="adm-hint" title={formatDateTime(provider.lastCheckedAt)}>
                {provider.lastCheckedAt ? `Checked ${timeAgo(provider.lastCheckedAt)}` : "Never checked"}
              </span>
            </div>
            <div className="adm-panel__body adm-col" style={{ gap: 14 }}>
              <p className="adm-hint">{KIND_COPY[provider.kind]} · {provider.episodeCount} variant{provider.episodeCount === 1 ? "" : "s"}</p>
              <div className="adm-split" style={{ gridTemplateColumns: "minmax(0, 1fr) 300px" }}>
                <div className="adm-fields">
                  <div className="adm-field">
                    <label htmlFor={`label-${provider.id}`}>Label</label>
                    <input
                      id={`label-${provider.id}`}
                      className="adm-input"
                      value={draft.label}
                      onChange={(event) => setDrafts((current) => ({ ...current, [provider.id]: { ...draft, label: event.target.value } }))}
                    />
                  </div>
                  <div className="adm-field span-2">
                    <label htmlFor={`config-${provider.id}`}>Config (JSON)</label>
                    <textarea
                      id={`config-${provider.id}`}
                      className="adm-textarea adm-mono"
                      style={{ minHeight: 120 }}
                      spellCheck={false}
                      value={draft.config}
                      onChange={(event) => setDrafts((current) => ({ ...current, [provider.id]: { ...draft, config: event.target.value } }))}
                    />
                    <small>
                      Demo: streams list. Owned media: bucket / prefix / publicUrl. External: embedUrl template containing {"{episode}"} or baseUrlPattern.
                    </small>
                  </div>
                </div>
                <div className="adm-col" style={{ gap: 10 }}>
                  <div className="adm-row" style={{ justifyContent: "space-between" }}>
                    <span>
                      <strong style={{ fontSize: 13 }}>Enabled</strong>
                      <div className="adm-hint">Resolve streams from this provider</div>
                    </span>
                    <label className="adm-switch">
                      <input type="checkbox" checked={provider.enabled} disabled={busy} aria-label={`Enable ${provider.label}`} onChange={(event) => void patch(provider, { enabled: event.target.checked })} />
                      <span />
                    </label>
                  </div>
                  <div className="adm-row" style={{ justifyContent: "space-between" }}>
                    <span>
                      <strong style={{ fontSize: 13 }}>External embed</strong>
                      <div className="adm-hint">Wraps playback in a sandboxed iframe</div>
                    </span>
                    <label className="adm-switch">
                      <input type="checkbox" checked={provider.external} disabled={busy} aria-label={`Mark ${provider.label} as external`} onChange={(event) => void patch(provider, { external: event.target.checked })} />
                      <span />
                    </label>
                  </div>
                  <div className="adm-row" style={{ marginTop: 6 }}>
                    <button type="button" className="adm-btn adm-btn--primary adm-btn--sm" disabled={busy} onClick={() => void saveDraft(provider)}>
                      {busy ? "Working…" : "Save changes"}
                    </button>
                    <button type="button" className="adm-btn adm-btn--secondary adm-btn--sm" disabled={busy} onClick={() => void check(provider)}>
                      Health check
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
