"use client";

import { useEffect, useState } from "react";
import { Badge, Button, Modal } from "@ssa/ui";
import type { ProfileDTO } from "@ssa/shared";
import { useSession } from "@/lib/session";
import { api } from "@/lib/client-api";
import { avatarSrc } from "@/lib/format";

const AVATARS = ["avatar-1", "avatar-2", "avatar-3", "avatar-4", "avatar-5", "avatar-6", "avatar-7", "avatar-8", "avatar-9", "avatar-10"];

export function ProfileGate() {
  const { user, profile, needsProfile, setActiveProfile, refresh } = useSession();
  const [pinTarget, setPinTarget] = useState<ProfileDTO | null>(null);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState("");
  const [avatar, setAvatar] = useState("avatar-1");
  const [isKids, setIsKids] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!needsProfile) {
      setPinTarget(null);
      setPin("");
      setAddOpen(false);
    }
  }, [needsProfile]);

  if (!user || !needsProfile || profile) return null;

  const choose = async (entry: ProfileDTO) => {
    setError(null);
    if (entry.hasPin) {
      setPinTarget(entry);
      setPin("");
      setPinError(null);
      return;
    }
    setActiveProfile(entry.id);
  };

  const submitPin = async () => {
    if (!pinTarget) return;
    setBusy(true);
    setPinError(null);
    try {
      await api.verifyPin(pinTarget.id, pin);
      setActiveProfile(pinTarget.id);
      setPinTarget(null);
    } catch (cause) {
      setPinError((cause as Error).message || "That PIN is not right");
    } finally {
      setBusy(false);
    }
  };

  const createProfile = async () => {
    if (!name.trim()) {
      setError("Give the profile a name");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { profile: created } = await api.createProfile({
        name: name.trim(),
        avatar,
        isKids,
        maxAgeRating: isKids ? 7 : null
      });
      await refresh();
      setActiveProfile(created.id);
      setAddOpen(false);
      setName("");
      setIsKids(false);
      setAvatar("avatar-1");
    } catch (cause) {
      setError((cause as Error).message || "Could not create the profile");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ssa-profile-gate" role="dialog" aria-modal="true" aria-label="Choose a profile">
      <div className="ssa-profile-gate__inner">
        <div className="ssa-profile-gate__brand">
          <span className="ssa-logo-mark">SSA</span>
        </div>
        <h1>Who&apos;s watching?</h1>
        <p className="ssa-profile-gate__sub">Pick a profile to keep watchlists and progress separate.</p>
        <div className="ssa-profile-grid">
          {user.profiles.map((entry) => (
            <button key={entry.id} type="button" className="ssa-profile-tile" onClick={() => void choose(entry)}>
              <span className="ssa-profile-tile__avatar">
                <img src={avatarSrc(entry.avatar)} alt="" width={132} height={132} />
              </span>
              <span className="ssa-profile-tile__name">{entry.name}</span>
              {entry.isKids ? <Badge tone="success">Kids</Badge> : null}
            </button>
          ))}
          {user.profiles.length < 5 ? (
            <button type="button" className="ssa-profile-tile ssa-profile-tile--add" onClick={() => setAddOpen(true)}>
              <span className="ssa-profile-tile__avatar ssa-profile-tile__avatar--add" aria-hidden="true">
                +
              </span>
              <span className="ssa-profile-tile__name">Add Profile</span>
            </button>
          ) : null}
        </div>
        {error ? <p className="ssa-error-text">{error}</p> : null}
        <p className="ssa-profile-gate__hint">You can switch profiles any time from the avatar menu.</p>
      </div>

      <Modal
        open={Boolean(pinTarget)}
        onOpenChange={(open) => {
          if (!open) setPinTarget(null);
        }}
        title={`Enter ${pinTarget?.name ?? "profile"}'s PIN`}
        description="This profile is protected."
        footer={
          <>
            <Button variant="ghost" onClick={() => setPinTarget(null)}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void submitPin()} disabled={!/^\d{4,8}$/.test(pin)}>
              Unlock
            </Button>
          </>
        }
      >
        <label className="ssa-field">
          <span className="ssa-label">PIN</span>
          <input
            className="ssa-input"
            inputMode="numeric"
            autoComplete="off"
            maxLength={8}
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
            onKeyDown={(event) => {
              if (event.key === "Enter") void submitPin();
            }}
          />
        </label>
        {pinError ? <p className="ssa-error-text">{pinError}</p> : null}
      </Modal>

      <Modal
        open={addOpen}
        onOpenChange={setAddOpen}
        title="Add a profile"
        description="Profiles keep separate watchlists, progress and recommendations."
        footer={
          <>
            <Button variant="ghost" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} onClick={() => void createProfile()}>
              Create profile
            </Button>
          </>
        }
      >
        <label className="ssa-field">
          <span className="ssa-label">Name</span>
          <input
            className="ssa-input"
            value={name}
            maxLength={24}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Sam"
          />
        </label>
        <div className="ssa-field">
          <span className="ssa-label">Avatar</span>
          <div className="ssa-avatar-picker">
            {AVATARS.map((entry) => (
              <button
                key={entry}
                type="button"
                className={`ssa-avatar-choice ${avatar === entry ? "is-active" : ""}`}
                onClick={() => setAvatar(entry)}
                aria-pressed={avatar === entry}
                aria-label={`Avatar ${entry.replace("avatar-", "")}`}
              >
                <img src={avatarSrc(entry)} alt="" width={56} height={56} />
              </button>
            ))}
          </div>
        </div>
        <label className="ssa-check">
          <input type="checkbox" checked={isKids} onChange={(event) => setIsKids(event.target.checked)} />
          <span>Kids profile (limits catalog to family-friendly titles)</span>
        </label>
        {error ? <p className="ssa-error-text">{error}</p> : null}
      </Modal>
    </div>
  );
}
