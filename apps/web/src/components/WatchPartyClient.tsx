"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useToast } from "@ssa/ui";
import type { PartyStateDTO } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { useSession } from "@/lib/session";
import { PartyIcon } from "./icons";

export function WatchPartyClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const { user, profile, loading } = useSession();
  const [code, setCode] = useState((searchParams.get("code") ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6));
  const [preview, setPreview] = useState<PartyStateDTO | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [joining, setJoining] = useState(false);

  const lookup = useCallback(
    async (value: string) => {
      const clean = value.trim().toUpperCase();
      if (clean.length !== 6) {
        setPreview(null);
        setPreviewError(null);
        return;
      }
      if (!user) {
        setPreview(null);
        setPreviewError("Sign in to look up a watch party.");
        return;
      }
      setLooking(true);
      setPreviewError(null);
      try {
        const { party } = await api.party(clean);
        setPreview(party);
      } catch (cause) {
        setPreview(null);
        setPreviewError((cause as Error).message || "No party found with that code");
      } finally {
        setLooking(false);
      }
    },
    [user]
  );

  useEffect(() => {
    const initial = searchParams.get("code");
    if (initial && initial.length === 6) void lookup(initial);
  }, [searchParams, lookup]);

  const join = async () => {
    const clean = code.trim().toUpperCase();
    if (clean.length !== 6) {
      toast.error("Enter the 6-character room code");
      return;
    }
    if (!user || !profile) {
      router.push(`/login?next=${encodeURIComponent(`/watch-party?code=${clean}`)}`);
      return;
    }
    setJoining(true);
    try {
      const { party } = await api.joinParty({ code: clean, profileId: profile.id });
      router.push(`/watch/${party.slug}?ep=${party.episodeId ?? ""}&party=${party.code}`);
    } catch (cause) {
      toast.error((cause as Error).message || "Could not join the party");
    } finally {
      setJoining(false);
    }
  };

  return (
    <div className="ssa-container ssa-page">
      <div className="ssa-panel ssa-party-join">
        <div className="ssa-panel__head">
          <h1 style={{ fontSize: 20, display: "flex", alignItems: "center", gap: 8 }}>
            <PartyIcon size={20} /> Join a watch party
          </h1>
        </div>
        <div className="ssa-panel__body ssa-stack">
          <p className="ssa-hint">
            Enter the room code your host shared. Everyone watches in sync — the host controls play, pause and seek, and
            everyone can chat and react.
          </p>
          <div className="ssa-field">
            <label className="ssa-label" htmlFor="party-code">
              Room code
            </label>
            <input
              id="party-code"
              className="ssa-input"
              style={{ textTransform: "uppercase", letterSpacing: "0.18em", fontWeight: 800, fontSize: 20 }}
              placeholder="ABC123"
              value={code}
              maxLength={6}
              autoComplete="off"
              onChange={(event) => {
                const next = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
                setCode(next);
                if (next.length === 6) void lookup(next);
                else {
                  setPreview(null);
                  setPreviewError(null);
                }
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") void join();
              }}
            />
          </div>

          {looking ? <p className="ssa-hint">Looking up room…</p> : null}
          {previewError ? (
            <p className="ssa-error-text" role="alert">
              {previewError}
            </p>
          ) : null}
          {preview ? (
            <div className="ssa-banner ssa-banner--success" role="status">
              <span>
                Room <strong>{preview.code}</strong> is live — episode {preview.episodeNumber ?? "?"} · {preview.members.length}{" "}
                watching. {preview.hostProfileId === profile?.id ? "You are the host." : "You will join as a guest."}
              </span>
            </div>
          ) : null}

          {!user && !loading ? (
            <p className="ssa-hint">
              You need an account to join.{" "}
              <Link href={`/login?next=${encodeURIComponent(`/watch-party?code=${code}`)}`} style={{ color: "var(--ssa-orange)", fontWeight: 700 }}>
                Sign in
              </Link>{" "}
              or{" "}
              <Link href="/signup" style={{ color: "var(--ssa-orange)", fontWeight: 700 }}>
                create one free
              </Link>
              .
            </p>
          ) : null}

          <button type="button" className="ssa-btn ssa-btn--primary ssa-btn--lg" onClick={() => void join()} disabled={joining || code.length !== 6}>
            {joining ? "Joining…" : "Join party"}
          </button>
          <p className="ssa-hint">
            Want to host? Open any episode and press <strong>Watch party</strong>. You can also{" "}
            <Link href="/browse" style={{ color: "var(--ssa-orange)", fontWeight: 700 }}>
              find something to watch
            </Link>{" "}
            first.
          </p>
        </div>
      </div>
    </div>
  );
}
