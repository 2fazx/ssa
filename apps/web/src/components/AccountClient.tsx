"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { EmptyState, Skeleton, useToast } from "@ssa/ui";
import type { DeviceSessionDTO, NotificationDTO, ProfileDTO, UserSettings } from "@ssa/shared";
import { api } from "@/lib/client-api";
import { useSession } from "@/lib/session";
import { avatarSrc, timeAgo } from "@/lib/format";
import { usePlayerPrefs } from "@/store/player";
import { BellIcon, BookmarkIcon, ChevronRightIcon, DownloadIcon, LogoutIcon, SettingsIcon, UserIcon } from "./icons";

const AVATARS = Array.from({ length: 10 }, (_, index) => `avatar-${index + 1}`);
const AGE_RATINGS = [
  { value: 7, label: "All ages (7+)" },
  { value: 13, label: "Teens (13+)" },
  { value: 16, label: "Older teens (16+)" }
];
const TABS = [
  { id: "overview", label: "Overview", icon: UserIcon },
  { id: "profiles", label: "Profiles", icon: BookmarkIcon },
  { id: "playback", label: "Playback", icon: SettingsIcon },
  { id: "notifications", label: "Notifications", icon: BellIcon },
  { id: "devices", label: "Devices", icon: DownloadIcon },
  { id: "privacy", label: "Privacy", icon: SettingsIcon }
] as const;

type TabId = (typeof TABS)[number]["id"];

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) output[index] = raw.charCodeAt(index);
  return output;
}

export function AccountClient() {
  const router = useRouter();
  const toast = useToast();
  const { user, profile, loading, signOut, refresh, updateUser, setActiveProfile } = useSession();
  const prefs = usePlayerPrefs();
  const [tab, setTab] = useState<TabId>("overview");

  // Overview
  const [displayName, setDisplayName] = useState("");
  const [savingName, setSavingName] = useState(false);

  // Profiles
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editAvatar, setEditAvatar] = useState("avatar-1");
  const [editKids, setEditKids] = useState(false);
  const [editPin, setEditPin] = useState("");
  const [editAge, setEditAge] = useState<number>(13);
  const [profileBusy, setProfileBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newAvatar, setNewAvatar] = useState("avatar-1");
  const [newKids, setNewKids] = useState(false);
  const [newPin, setNewPin] = useState("");
  const [newAge, setNewAge] = useState(13);

  // Notifications
  const [notifications, setNotifications] = useState<NotificationDTO[]>([]);
  const [notifBusy, setNotifBusy] = useState(false);
  const [pushSupported, setPushSupported] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushEndpoint, setPushEndpoint] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [notifSettings, setNotifSettings] = useState({ newEpisodes: true, reminders: true, watchParty: true });

  // Devices
  const [devices, setDevices] = useState<DeviceSessionDTO[] | null>(null);

  // Privacy
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      const settings = (user.settings ?? {}) as UserSettings;
      setNotifSettings({
        newEpisodes: settings.notifications?.newEpisodes ?? true,
        reminders: settings.notifications?.reminders ?? true,
        watchParty: settings.notifications?.watchParty ?? true
      });
    }
  }, [user]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setPushSupported("serviceWorker" in navigator && "PushManager" in window && "Notification" in window);
    if ("serviceWorker" in navigator && "PushManager" in window) {
      navigator.serviceWorker.ready
        .then((registration) => registration.pushManager.getSubscription())
        .then((subscription) => {
          setPushSubscribed(Boolean(subscription));
          setPushEndpoint(subscription?.endpoint ?? null);
        })
        .catch(() => undefined);
    }
  }, []);

  const loadDevices = useCallback(() => {
    api
      .devices()
      .then((response) => setDevices(response.items))
      .catch(() => setDevices([]));
  }, []);

  useEffect(() => {
    if (tab === "devices" && user && devices === null) loadDevices();
  }, [tab, user, devices, loadDevices]);

  useEffect(() => {
    if (tab === "notifications" && user) {
      api
        .notifications()
        .then((response) => setNotifications(response.items))
        .catch(() => setNotifications([]));
    }
  }, [tab, user]);

  const saveName = async () => {
    const name = displayName.trim();
    if (!name) {
      toast.error("Display name cannot be empty");
      return;
    }
    setSavingName(true);
    try {
      const { user: updated } = await api.updateMe({ displayName: name });
      updateUser(updated);
      toast.success("Profile updated");
    } catch (cause) {
      toast.error((cause as Error).message || "Could not update your name");
    } finally {
      setSavingName(false);
    }
  };

  const changeTheme = async (theme: "dark" | "light") => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem("ssa.theme", theme);
    } catch {
      // theme still applies for this session
    }
    try {
      const { user: updated } = await api.updateMe({ theme });
      updateUser(updated);
    } catch {
      // local application already succeeded
    }
  };

  const startEdit = (entry: ProfileDTO) => {
    setEditing(entry.id);
    setEditName(entry.name);
    setEditAvatar(entry.avatar);
    setEditKids(entry.isKids);
    setEditPin("");
    setEditAge(entry.maxAgeRating ?? 13);
  };

  const saveProfile = async (entry: ProfileDTO) => {
    const name = editName.trim();
    if (!name) {
      toast.error("Profile name cannot be empty");
      return;
    }
    if (editKids && editPin && !/^\d{4}$/.test(editPin)) {
      toast.error("Kids PIN must be exactly 4 digits");
      return;
    }
    setProfileBusy(true);
    try {
      await api.updateProfile(entry.id, {
        name,
        avatar: editAvatar,
        isKids: editKids,
        maxAgeRating: editKids ? editAge : null,
        kidsPin: editPin ? editPin : editKids && !entry.hasPin ? editPin : undefined
      });
      await refresh();
      setEditing(null);
      toast.success("Profile saved");
    } catch (cause) {
      toast.error((cause as Error).message || "Could not save the profile");
    } finally {
      setProfileBusy(false);
    }
  };

  const clearPin = async (entry: ProfileDTO) => {
    setProfileBusy(true);
    try {
      await api.updateProfile(entry.id, { kidsPin: null });
      await refresh();
      toast.toast("PIN removed");
    } catch (cause) {
      toast.error((cause as Error).message || "Could not remove the PIN");
    } finally {
      setProfileBusy(false);
    }
  };

  const removeProfile = async (entry: ProfileDTO) => {
    if (user && user.profiles.length <= 1) {
      toast.error("An account needs at least one profile");
      return;
    }
    setProfileBusy(true);
    try {
      await api.deleteProfile(entry.id);
      await refresh();
      if (profile?.id === entry.id) {
        const next = user?.profiles.find((candidate) => candidate.id !== entry.id);
        if (next) setActiveProfile(next.id);
      }
      toast.toast(`Deleted ${entry.name}`);
    } catch (cause) {
      toast.error((cause as Error).message || "Could not delete the profile");
    } finally {
      setProfileBusy(false);
    }
  };

  const createProfile = async () => {
    const name = newName.trim();
    if (!name) {
      toast.error("Give the profile a name");
      return;
    }
    if (newKids && newPin && !/^\d{4}$/.test(newPin)) {
      toast.error("Kids PIN must be exactly 4 digits");
      return;
    }
    setProfileBusy(true);
    try {
      await api.createProfile({
        name,
        avatar: newAvatar,
        isKids: newKids,
        kidsPin: newKids && newPin ? newPin : undefined,
        maxAgeRating: newKids ? newAge : null
      });
      await refresh();
      setAdding(false);
      setNewName("");
      setNewPin("");
      toast.success("Profile added");
    } catch (cause) {
      toast.error((cause as Error).message || "Could not add the profile");
    } finally {
      setProfileBusy(false);
    }
  };

  const saveNotificationSetting = async (patch: Partial<typeof notifSettings>) => {
    const next = { ...notifSettings, ...patch };
    setNotifSettings(next);
    setNotifBusy(true);
    try {
      const current = (user?.settings ?? {}) as UserSettings;
      const { user: updated } = await api.updateMe({ settings: { ...current, notifications: next } });
      updateUser(updated);
    } catch (cause) {
      setNotifSettings(notifSettings);
      toast.error((cause as Error).message || "Could not save notification settings");
    } finally {
      setNotifBusy(false);
    }
  };

  const enablePush = async () => {
    if (!pushSupported) {
      toast.error("This browser does not support web push");
      return;
    }
    setPushBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        toast.error("Notifications were blocked in the browser");
        return;
      }
      const { publicKey } = await api.pushKey();
      if (!publicKey) {
        toast.error("Push notifications are not configured on this server");
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      const subscription =
        existing ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource
        }));
      const json = subscription.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) throw new Error("Push subscription is incomplete");
      await api.subscribePush({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } });
      setPushSubscribed(true);
      setPushEndpoint(json.endpoint);
      toast.success("Push notifications enabled");
    } catch (cause) {
      toast.error((cause as Error).message || "Could not enable push notifications");
    } finally {
      setPushBusy(false);
    }
  };

  const disablePush = async () => {
    setPushBusy(true);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      const endpoint = subscription?.endpoint ?? pushEndpoint;
      if (subscription) await subscription.unsubscribe();
      if (endpoint) await api.unsubscribePush(endpoint).catch(() => undefined);
      setPushSubscribed(false);
      setPushEndpoint(null);
      toast.toast("Push notifications disabled");
    } catch (cause) {
      toast.error((cause as Error).message || "Could not disable push notifications");
    } finally {
      setPushBusy(false);
    }
  };

  const markAllRead = async () => {
    try {
      await api.readAllNotifications();
      setNotifications((current) => current.map((entry) => ({ ...entry, readAt: entry.readAt ?? new Date().toISOString() })));
    } catch (cause) {
      toast.error((cause as Error).message || "Could not mark notifications as read");
    }
  };

  const readOne = async (id: string) => {
    try {
      await api.readNotification(id);
      setNotifications((current) => current.map((entry) => (entry.id === id ? { ...entry, readAt: entry.readAt ?? new Date().toISOString() } : entry)));
    } catch {
      // non-critical
    }
  };

  const revokeDevice = async (id: string) => {
    try {
      await api.revokeDevice(id);
      setDevices((current) => (current ?? []).filter((entry) => entry.id !== id));
      toast.toast("Session signed out");
    } catch (cause) {
      toast.error((cause as Error).message || "Could not revoke the session");
    }
  };

  const deleteAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    if (deleteConfirm !== "DELETE") {
      toast.error('Type DELETE to confirm');
      return;
    }
    setDeleting(true);
    try {
      await api.deleteMe(deletePassword);
      toast.toast("Account deleted");
      await signOut();
      router.replace("/");
    } catch (cause) {
      toast.error((cause as Error).message || "Could not delete the account");
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="ssa-container ssa-page" aria-busy="true">
        <Skeleton className="ssa-skeleton--title" />
        <Skeleton style={{ height: 320, marginTop: 20 }} />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="ssa-container ssa-page">
        <EmptyState
          icon={<UserIcon size={40} />}
          title="Sign in to your account"
          body="Manage profiles, playback defaults, notifications and connected devices."
          action={
            <Link href="/login?next=/account" className="ssa-btn ssa-btn--primary ssa-btn--lg">
              Sign in
            </Link>
          }
        />
      </div>
    );
  }

  const theme = (user.theme === "light" ? "light" : "dark") as "dark" | "light";

  return (
    <div className="ssa-container ssa-page">
      <div className="ssa-page-head">
        <h1 className="ssa-page-title">Account</h1>
        <p className="ssa-page-sub">Signed in as {user.email}</p>
      </div>

      <div className="ssa-account__grid">
        <nav className="ssa-account__nav" aria-label="Account sections">
          {TABS.map((entry) => {
            const Icon = entry.icon;
            return (
              <button key={entry.id} type="button" className={tab === entry.id ? "is-active" : ""} aria-current={tab === entry.id ? "page" : undefined} onClick={() => setTab(entry.id)}>
                <Icon size={18} /> {entry.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              void signOut().then(() => router.replace("/"));
            }}
          >
            <LogoutIcon size={18} /> Sign out
          </button>
        </nav>

        <div className="ssa-account__content">
          {tab === "overview" ? (
            <>
              <section className="ssa-panel">
                <div className="ssa-panel__head">
                  <h2>Your account</h2>
                </div>
                <div className="ssa-panel__body ssa-stack">
                  <div className="ssa-account__hero">
                    <div className="ssa-account__avatar">
                      <img src={avatarSrc(profile?.avatar ?? user.profiles[0]?.avatar ?? "avatar-1")} alt="" />
                    </div>
                    <div>
                      <strong style={{ fontSize: 20 }}>{profile?.name ?? user.displayName}</strong>
                      <p className="ssa-hint">
                        Watching as {profile?.name ?? "—"}
                        {profile?.isKids ? " · Kids profile" : ""}
                      </p>
                    </div>
                    {user.role === "ADMIN" ? (
                      <a href="/admin" className="ssa-btn ssa-btn--secondary ssa-btn--sm" style={{ marginLeft: "auto" }}>
                        Open admin <ChevronRightIcon size={14} />
                      </a>
                    ) : null}
                  </div>
                  <div className="ssa-field">
                    <label className="ssa-label" htmlFor="account-name">
                      Display name
                    </label>
                    <div className="ssa-inline" style={{ flexWrap: "nowrap" }}>
                      <input id="account-name" className="ssa-input" maxLength={40} value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
                      <button type="button" className="ssa-btn ssa-btn--primary" disabled={savingName || displayName.trim() === user.displayName} onClick={() => void saveName()}>
                        {savingName ? "Saving…" : "Save"}
                      </button>
                    </div>
                  </div>
                  <div className="ssa-stat-row">
                    <span>Email</span>
                    <span>{user.email}</span>
                  </div>
                  <div className="ssa-stat-row">
                    <span>Member since</span>
                    <span>{new Date(user.createdAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}</span>
                  </div>
                  <div className="ssa-stat-row">
                    <span>Role</span>
                    <span>{user.role === "ADMIN" ? "Administrator" : "Viewer"}</span>
                  </div>
                </div>
              </section>

              <section className="ssa-panel">
                <div className="ssa-panel__head">
                  <h2>Appearance</h2>
                </div>
                <div className="ssa-panel__body ssa-settings-grid">
                  <div className="ssa-settings-row">
                    <div className="ssa-settings-row__copy">
                      <strong>Theme</strong>
                      <small>Dark is the default. Light keeps the same contrast and orange accent.</small>
                    </div>
                    <div className="ssa-chip-row">
                      {(["dark", "light"] as const).map((option) => (
                        <button
                          key={option}
                          type="button"
                          className={`ssa-chip ${theme === option ? "is-active" : ""}`}
                          aria-pressed={theme === option}
                          onClick={() => void changeTheme(option)}
                        >
                          {option === "dark" ? "Dark" : "Light"}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </section>
            </>
          ) : null}

          {tab === "profiles" ? (
            <section className="ssa-panel">
              <div className="ssa-panel__head">
                <h2>Profiles</h2>
                <button type="button" className="ssa-btn ssa-btn--primary ssa-btn--sm" onClick={() => setAdding((value) => !value)} aria-expanded={adding}>
                  {adding ? "Close" : "Add profile"}
                </button>
              </div>
              <div className="ssa-panel__body ssa-stack">
                {adding ? (
                  <div className="ssa-banner" style={{ display: "grid", gap: 12 }}>
                    <div className="ssa-field">
                      <label className="ssa-label" htmlFor="new-profile-name">
                        Name
                      </label>
                      <input id="new-profile-name" className="ssa-input" maxLength={24} value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Profile name" />
                    </div>
                    <div>
                      <span className="ssa-label" style={{ display: "block", marginBottom: 6 }}>
                        Avatar
                      </span>
                      <div className="ssa-avatar-picker" style={{ maxWidth: 320 }}>
                        {AVATARS.map((avatar) => (
                          <button key={avatar} type="button" className={`ssa-avatar-choice ${newAvatar === avatar ? "is-active" : ""}`} onClick={() => setNewAvatar(avatar)} aria-label={`Avatar ${avatar.split("-")[1]}`} aria-pressed={newAvatar === avatar}>
                            <img src={avatarSrc(avatar)} alt="" />
                          </button>
                        ))}
                      </div>
                    </div>
                    <label className="ssa-check">
                      <input type="checkbox" checked={newKids} onChange={(event) => setNewKids(event.target.checked)} />
                      <span>
                        <strong>Kids profile</strong>
                        <br />
                        <span className="ssa-hint">Hides titles above the chosen age rating.</span>
                      </span>
                    </label>
                    {newKids ? (
                      <div className="ssa-inline" style={{ alignItems: "flex-end" }}>
                        <div className="ssa-field">
                          <label className="ssa-label" htmlFor="new-age">
                            Maximum age rating
                          </label>
                          <select id="new-age" className="ssa-select" value={newAge} onChange={(event) => setNewAge(Number(event.target.value))}>
                            {AGE_RATINGS.map((entry) => (
                              <option key={entry.value} value={entry.value}>
                                {entry.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="ssa-field">
                          <label className="ssa-label" htmlFor="new-pin">
                            PIN (optional, 4 digits)
                          </label>
                          <input id="new-pin" className="ssa-input" inputMode="numeric" maxLength={4} value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="••••" />
                        </div>
                      </div>
                    ) : null}
                    <div className="ssa-inline">
                      <button type="button" className="ssa-btn ssa-btn--primary" disabled={profileBusy || !newName.trim()} onClick={() => void createProfile()}>
                        {profileBusy ? "Saving…" : "Create profile"}
                      </button>
                      <button type="button" className="ssa-btn ssa-btn--ghost" onClick={() => setAdding(false)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}

                {user.profiles.map((entry) => (
                  <div key={entry.id} style={{ display: "grid", gap: 10 }}>
                    <div className="ssa-profile-row">
                      <img src={avatarSrc(entry.avatar)} alt="" />
                      <div className="ssa-profile-row__copy">
                        <strong>
                          {entry.name} {profile?.id === entry.id ? <span className="ssa-badge ssa-badge--new">Active</span> : null}
                        </strong>
                        <small>
                          {entry.isKids ? `Kids profile · up to ${entry.maxAgeRating ?? 13}+` : "Standard profile"}
                          {entry.hasPin ? " · PIN set" : ""}
                        </small>
                      </div>
                      {profile?.id !== entry.id ? (
                        <button type="button" className="ssa-btn ssa-btn--secondary ssa-btn--sm" onClick={() => setActiveProfile(entry.id)}>
                          Switch to
                        </button>
                      ) : null}
                      <button type="button" className="ssa-btn ssa-btn--ghost ssa-btn--sm" onClick={() => (editing === entry.id ? setEditing(null) : startEdit(entry))}>
                        {editing === entry.id ? "Close" : "Edit"}
                      </button>
                    </div>
                    {editing === entry.id ? (
                      <div className="ssa-banner" style={{ display: "grid", gap: 12 }}>
                        <div className="ssa-field">
                          <label className="ssa-label" htmlFor={`edit-name-${entry.id}`}>
                            Name
                          </label>
                          <input id={`edit-name-${entry.id}`} className="ssa-input" maxLength={24} value={editName} onChange={(event) => setEditName(event.target.value)} />
                        </div>
                        <div>
                          <span className="ssa-label" style={{ display: "block", marginBottom: 6 }}>
                            Avatar
                          </span>
                          <div className="ssa-avatar-picker" style={{ maxWidth: 320 }}>
                            {AVATARS.map((avatar) => (
                              <button key={avatar} type="button" className={`ssa-avatar-choice ${editAvatar === avatar ? "is-active" : ""}`} onClick={() => setEditAvatar(avatar)} aria-pressed={editAvatar === avatar} aria-label={`Avatar ${avatar.split("-")[1]}`}>
                                <img src={avatarSrc(avatar)} alt="" />
                              </button>
                            ))}
                          </div>
                        </div>
                        <label className="ssa-check">
                          <input type="checkbox" checked={editKids} onChange={(event) => setEditKids(event.target.checked)} />
                          <span>
                            <strong>Kids profile</strong>
                          </span>
                        </label>
                        {editKids ? (
                          <div className="ssa-inline" style={{ alignItems: "flex-end" }}>
                            <div className="ssa-field">
                              <label className="ssa-label" htmlFor={`edit-age-${entry.id}`}>
                                Maximum age rating
                              </label>
                              <select id={`edit-age-${entry.id}`} className="ssa-select" value={editAge} onChange={(event) => setEditAge(Number(event.target.value))}>
                                {AGE_RATINGS.map((option) => (
                                  <option key={option.value} value={option.value}>
                                    {option.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="ssa-field">
                              <label className="ssa-label" htmlFor={`edit-pin-${entry.id}`}>
                                {entry.hasPin ? "New PIN (blank to keep)" : "PIN (optional, 4 digits)"}
                              </label>
                              <input id={`edit-pin-${entry.id}`} className="ssa-input" inputMode="numeric" maxLength={4} value={editPin} onChange={(event) => setEditPin(event.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="••••" />
                            </div>
                          </div>
                        ) : null}
                        <div className="ssa-inline">
                          <button type="button" className="ssa-btn ssa-btn--primary ssa-btn--sm" disabled={profileBusy} onClick={() => void saveProfile(entry)}>
                            Save changes
                          </button>
                          {entry.hasPin ? (
                            <button type="button" className="ssa-btn ssa-btn--secondary ssa-btn--sm" disabled={profileBusy} onClick={() => void clearPin(entry)}>
                              Remove PIN
                            </button>
                          ) : null}
                          <button type="button" className="ssa-btn ssa-btn--ghost ssa-btn--sm" disabled={profileBusy} onClick={() => void removeProfile(entry)}>
                            Delete profile
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {tab === "playback" ? (
            <section className="ssa-panel">
              <div className="ssa-panel__head">
                <h2>Playback defaults</h2>
                <button type="button" className="ssa-btn ssa-btn--ghost ssa-btn--sm" onClick={() => prefs.reset()}>
                  Reset to defaults
                </button>
              </div>
              <div className="ssa-panel__body ssa-settings-grid">
                <div className="ssa-settings-row">
                  <div className="ssa-settings-row__copy">
                    <strong>Autoplay next episode</strong>
                    <small>Start the next episode automatically when one finishes.</small>
                  </div>
                  <label className="ssa-switch">
                    <input type="checkbox" checked={prefs.autoplay} aria-label="Autoplay next episode" onChange={(event) => prefs.set("autoplay", event.target.checked)} />
                    <span />
                  </label>
                </div>
                <div className="ssa-settings-row">
                  <div className="ssa-settings-row__copy">
                    <strong>Skip intro and recap automatically</strong>
                    <small>Jump past opening themes and recaps without pressing the skip button.</small>
                  </div>
                  <label className="ssa-switch">
                    <input type="checkbox" checked={prefs.skipIntro} aria-label="Skip intro automatically" onChange={(event) => prefs.set("skipIntro", event.target.checked)} />
                    <span />
                  </label>
                </div>
                <div className="ssa-settings-row">
                  <div className="ssa-settings-row__copy">
                    <strong>Preferred audio</strong>
                    <small>Dubs are used whenever a title has one; episodes without a dub fall back to the original audio.</small>
                  </div>
                  <div className="ssa-chip-row">
                    {(["SUB", "DUB"] as const).map((mode) => (
                      <button key={mode} type="button" className={`ssa-chip ${prefs.preferredAudio === mode ? "is-active" : ""}`} aria-pressed={prefs.preferredAudio === mode} onClick={() => prefs.set("preferredAudio", mode)}>
                        {mode === "SUB" ? "Subtitled" : "English Dub"}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="ssa-settings-row">
                  <div className="ssa-settings-row__copy">
                    <strong>Quality cap</strong>
                    <small>Auto adapts to your connection. A cap saves data on slower links.</small>
                  </div>
                  <select className="ssa-select" style={{ width: "auto" }} value={prefs.qualityCap} aria-label="Quality cap" onChange={(event) => prefs.set("qualityCap", event.target.value as typeof prefs.qualityCap)}>
                    <option value="auto">Auto</option>
                    <option value="1080p">1080p</option>
                    <option value="720p">720p</option>
                    <option value="480p">480p</option>
                    <option value="360p">360p</option>
                  </select>
                </div>
                <div className="ssa-settings-row">
                  <div className="ssa-settings-row__copy">
                    <strong>Default volume</strong>
                    <small>Starting volume when a new episode opens.</small>
                  </div>
                  <div className="ssa-slider-row" style={{ minWidth: 200 }}>
                    <input type="range" min={0} max={1} step={0.05} value={prefs.volume} aria-label="Default volume" onChange={(event) => prefs.patch({ volume: Number(event.target.value), muted: false })} />
                    <span>{Math.round(prefs.volume * 100)}%</span>
                  </div>
                </div>
                <div className="ssa-settings-row">
                  <div className="ssa-settings-row__copy">
                    <strong>Subtitle size</strong>
                    <small>Applies to the custom player captions everywhere.</small>
                  </div>
                  <div className="ssa-chip-row">
                    {(["S", "M", "L"] as const).map((size) => (
                      <button key={size} type="button" className={`ssa-chip ${prefs.subtitleSize === size ? "is-active" : ""}`} aria-pressed={prefs.subtitleSize === size} onClick={() => prefs.set("subtitleSize", size)}>
                        {size}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          ) : null}

          {tab === "notifications" ? (
            <>
              <section className="ssa-panel">
                <div className="ssa-panel__head">
                  <h2>Notification preferences</h2>
                </div>
                <div className="ssa-panel__body ssa-settings-grid">
                  <div className="ssa-settings-row">
                    <div className="ssa-settings-row__copy">
                      <strong>New episodes</strong>
                      <small>Notify me when a series on my watchlist releases an episode.</small>
                    </div>
                    <label className="ssa-switch">
                      <input type="checkbox" checked={notifSettings.newEpisodes} disabled={notifBusy} aria-label="New episode notifications" onChange={(event) => void saveNotificationSetting({ newEpisodes: event.target.checked })} />
                      <span />
                    </label>
                  </div>
                  <div className="ssa-settings-row">
                    <div className="ssa-settings-row__copy">
                      <strong>Reminders</strong>
                      <small>Ping me when a scheduled episode I set a reminder for goes live.</small>
                    </div>
                    <label className="ssa-switch">
                      <input type="checkbox" checked={notifSettings.reminders} disabled={notifBusy} aria-label="Reminder notifications" onChange={(event) => void saveNotificationSetting({ reminders: event.target.checked })} />
                      <span />
                    </label>
                  </div>
                  <div className="ssa-settings-row">
                    <div className="ssa-settings-row__copy">
                      <strong>Watch party invites</strong>
                      <small>Let friends notify me when they open a party.</small>
                    </div>
                    <label className="ssa-switch">
                      <input type="checkbox" checked={notifSettings.watchParty} disabled={notifBusy} aria-label="Watch party notifications" onChange={(event) => void saveNotificationSetting({ watchParty: event.target.checked })} />
                      <span />
                    </label>
                  </div>
                  <div className="ssa-settings-row">
                    <div className="ssa-settings-row__copy">
                      <strong>Browser push notifications</strong>
                      <small>{pushSupported ? "Delivered through your browser's push service. No third-party trackers." : "This browser does not support web push."}</small>
                    </div>
                    {pushSubscribed ? (
                      <button type="button" className="ssa-btn ssa-btn--secondary ssa-btn--sm" disabled={pushBusy} onClick={() => void disablePush()}>
                        {pushBusy ? "Working…" : "Disable push"}
                      </button>
                    ) : (
                      <button type="button" className="ssa-btn ssa-btn--primary ssa-btn--sm" disabled={pushBusy || !pushSupported} onClick={() => void enablePush()}>
                        {pushBusy ? "Enabling…" : "Enable push"}
                      </button>
                    )}
                  </div>
                </div>
              </section>

              <section className="ssa-panel">
                <div className="ssa-panel__head">
                  <h2>Inbox</h2>
                  {notifications.some((entry) => !entry.readAt) ? (
                    <button type="button" className="ssa-btn ssa-btn--ghost ssa-btn--sm" onClick={() => void markAllRead()}>
                      Mark all read
                    </button>
                  ) : null}
                </div>
                <div className="ssa-panel__body">
                  {notifications.length === 0 ? (
                    <p className="ssa-hint">No notifications yet.</p>
                  ) : (
                    notifications.map((entry) => (
                      <div key={entry.id} className={`ssa-notification ${entry.readAt ? "" : "is-unread"}`}>
                        <strong>{entry.title}</strong>
                        <span>{entry.body}</span>
                        <small>
                          {timeAgo(entry.createdAt)}
                          {!entry.readAt ? (
                            <>
                              {" · "}
                              <button type="button" className="ssa-comment__del" onClick={() => void readOne(entry.id)}>
                                Mark read
                              </button>
                            </>
                          ) : null}
                        </small>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </>
          ) : null}

          {tab === "devices" ? (
            <section className="ssa-panel">
              <div className="ssa-panel__head">
                <h2>Connected devices</h2>
                <button type="button" className="ssa-btn ssa-btn--ghost ssa-btn--sm" onClick={loadDevices}>
                  Refresh
                </button>
              </div>
              <div className="ssa-panel__body">
                {devices === null ? (
                  <p className="ssa-hint">Loading sessions…</p>
                ) : devices.length === 0 ? (
                  <p className="ssa-hint">No sessions found.</p>
                ) : (
                  devices.map((device) => (
                    <div key={device.id} className="ssa-device-row">
                      <div className="ssa-device-row__copy">
                        <strong>
                          {device.userAgent ?? "Unknown device"}
                          {device.current ? <span className="ssa-badge ssa-badge--new" style={{ marginLeft: 8 }}>This device</span> : null}
                        </strong>
                        <small>
                          Last seen {timeAgo(device.lastUsedAt)} · Signed in {new Date(device.createdAt).toLocaleDateString()}
                        </small>
                        <small>{device.ip ?? "Unknown IP"}</small>
                      </div>
                      <button type="button" className="ssa-btn ssa-btn--secondary ssa-btn--sm" onClick={() => void revokeDevice(device.id)}>
                        Sign out
                      </button>
                    </div>
                  ))
                )}
              </div>
            </section>
          ) : null}

          {tab === "privacy" ? (
            <>
              <section className="ssa-panel">
                <div className="ssa-panel__head">
                  <h2>Privacy</h2>
                </div>
                <div className="ssa-panel__body ssa-stack">
                  <p style={{ fontSize: 14, color: "#dcdcdc" }}>
                    SSA runs zero ads, zero third-party trackers and zero analytics beacons. Your watch history, watchlist and
                    comments are stored in the SSA database only to power your own experience. We never sell or share them.
                  </p>
                  <ul className="ssa-prose" style={{ listStyle: "disc", paddingLeft: 20, gap: 6 }}>
                    <li>No advertising identifiers, pixel tags or session replay.</li>
                    <li>Stream URLs are signed and expire after two hours.</li>
                    <li>Offline downloads stay in your browser&apos;s local cache and never leave your device.</li>
                    <li>External embeds, when a provider uses them, run in a sandboxed iframe with no same-origin access to SSA.</li>
                  </ul>
                  <p className="ssa-hint">
                    Read the full <Link href="/privacy" style={{ color: "var(--ssa-orange)", fontWeight: 700 }}>privacy policy</Link>.
                  </p>
                </div>
              </section>

              <section className="ssa-panel" style={{ borderColor: "rgba(255, 77, 109, 0.45)" }}>
                <div className="ssa-panel__head">
                  <h2 style={{ color: "var(--ssa-error)" }}>Delete account</h2>
                </div>
                <div className="ssa-panel__body">
                  <form className="ssa-stack" onSubmit={deleteAccount}>
                    <p style={{ fontSize: 14, color: "#dcdcdc" }}>
                      This permanently deletes your account, profiles, watch history, watchlist, ratings and comments. It
                      cannot be undone.
                    </p>
                    <div className="ssa-field">
                      <label className="ssa-label" htmlFor="delete-password">
                        Confirm your password
                      </label>
                      <input id="delete-password" className="ssa-input" type="password" autoComplete="current-password" value={deletePassword} onChange={(event) => setDeletePassword(event.target.value)} />
                    </div>
                    <div className="ssa-field">
                      <label className="ssa-label" htmlFor="delete-confirm">
                        Type DELETE to confirm
                      </label>
                      <input id="delete-confirm" className="ssa-input" value={deleteConfirm} onChange={(event) => setDeleteConfirm(event.target.value)} placeholder="DELETE" />
                    </div>
                    <button type="submit" className="ssa-btn ssa-btn--danger" style={{ justifySelf: "start" }} disabled={deleting || !deletePassword || deleteConfirm !== "DELETE"}>
                      {deleting ? "Deleting…" : "Delete my account permanently"}
                    </button>
                  </form>
                </div>
              </section>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
