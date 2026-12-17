/* SSA desktop — core: constants, state persistence, lookups, router, toasts.
   Plain script (no bundler). Attaches everything to window.SSA. */

(() => {
  "use strict";

  const C = window.SSA_CATALOG;
  const TAURI = window.__TAURI__;
  const invoke = TAURI && TAURI.core && typeof TAURI.core.invoke === "function"
    ? (cmd, args) => TAURI.core.invoke(cmd, args)
    : null;

  const LS_KEY = "ssa.desktop.state.v2";
  const DAY = 86_400_000;
  const HOUR = 3_600_000;
  const COMPLETE_RATIO = 0.92;
  const MAX_PROFILES = 5;
  const MAX_CUSTOM_AVATAR_BYTES = 512 * 1024;
  const AVATARS = Array.from({ length: 28 }, (_, i) => `avatars/avatar-${i + 1}.svg`);
  const PIN_RE = /^\d{4}$/;
  const PIN_MAX_FAILS = 5;
  const PIN_LOCK_BASE_MS = 30_000;
  const PIN_LOCK_MAX_MS = 15 * 60_000;
  const THEMES = Array.isArray(window.SSA_THEMES) ? window.SSA_THEMES : [];
  const THEME_IDS = THEMES.map((t) => t.id);
  const BACKDROPS = ["theme", "aurora", "mesh", "stars", "grid", "none"];
  const BACKDROP_LABELS = {
    theme: "Theme default",
    aurora: "Aurora ribbons",
    mesh: "Colour mesh",
    stars: "Starfield",
    grid: "Retro grid",
    none: "Flat (no ambience)",
  };
  const DEFAULT_APPEARANCE = { theme: "glass", backdrop: "theme", motion: true, glow: 75 };
  const PROFILE_NAME_MAX = 24;
  const CUSTOM_AVATAR_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
  const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
  const SUB_SIZES = { sm: 16, md: 21, lg: 28, xl: 36 };
  const SUB_COLORS = ["#ffffff", "#ffe082", "#ffd54f", "#a5f3fc"];
  const ROUTE_CHANGE = "ssa:route";

  const SSA = (window.SSA = {
    C,
    TAURI,
    invoke,
    LS_KEY,
    DAY,
    HOUR,
    COMPLETE_RATIO,
    MAX_PROFILES,
    MAX_CUSTOM_AVATAR_BYTES,
    AVATARS,
    THEMES,
    THEME_IDS,
    BACKDROPS,
    BACKDROP_LABELS,
    DEFAULT_APPEARANCE,
    SPEEDS,
    SUB_SIZES,
    SUB_COLORS,
    appInfo: { version: C.app.version || "1.0.0", relay_base: "", relay_ready: false, state_path: "" },
    state: null,
    profile: null,
    storageBackend: "memory",
  });

  // ── basic helpers ────────────────────────────────────────────────────────

  const esc = (value) =>
    String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  SSA.esc = esc;

  SSA.$ = (sel, root = document) => root.querySelector(sel);
  SSA.$$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  SSA.ic = (name, cls = "") =>
    `<svg class="${cls}" aria-hidden="true" focusable="false"><use href="#i-${name}"/></svg>`;

  SSA.clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  SSA.fmtClock = (sec) => {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return h > 0
      ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`
      : `${m}:${String(r).padStart(2, "0")}`;
  };

  SSA.fmtDur = (sec) => {
    const m = Math.round((Number(sec) || 0) / 60);
    if (m < 60) return `${m}m`;
    return `${Math.floor(m / 60)}h ${m % 60 ? `${m % 60}m` : ""}`.trim();
  };

  SSA.timeAgo = (ts) => {
    const diff = Date.now() - Number(ts || 0);
    if (diff < 60_000) return "just now";
    if (diff < HOUR) return `${Math.floor(diff / 60_000)}m ago`;
    if (diff < DAY) return `${Math.floor(diff / HOUR)}h ago`;
    const d = Math.floor(diff / DAY);
    return d === 1 ? "yesterday" : `${d}d ago`;
  };

  SSA.slugify = (name) =>
    String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  SSA.uid = (prefix = "id") => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  SSA.posterStyle = (anime) => {
    const p = anime && anime.palette;
    if (Array.isArray(p) && p.length >= 2) return `--p1:${p[0]};--p2:${p[1]};`;
    return "";
  };

  // ── PIN hashing ──────────────────────────────────────────────────────────
  // Synchronous SHA-256 so profile sanitising can migrate legacy plaintext
  // PINs without an async boundary. PINs are low-entropy (4 digits) by design:
  // the salted hash keeps them out of state files, and verifyPin() adds
  // escalating lockout against guessing at the profile gate.

  const SHA_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  function sha256Hex(input) {
    const bytes = new TextEncoder().encode(String(input));
    const len = bytes.length;
    const padded = ((len + 9 + 63) >> 6) << 6;
    const msg = new Uint8Array(padded);
    msg.set(bytes);
    msg[len] = 0x80;
    const view = new DataView(msg.buffer);
    const bits = len * 8;
    view.setUint32(padded - 8, Math.floor(bits / 0x100000000), false);
    view.setUint32(padded - 4, bits >>> 0, false);
    const H = new Uint32Array([
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ]);
    const w = new Uint32Array(64);
    const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;
    for (let off = 0; off < padded; off += 64) {
      for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(off + i * 4, false);
      for (let i = 16; i < 64; i += 1) {
        const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
        const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (let i = 0; i < 64; i += 1) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + SHA_K[i] + w[i]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    return Array.from(H, (x) => x.toString(16).padStart(8, "0")).join("");
  }

  function randomSalt() {
    const buf = new Uint8Array(16);
    if (window.crypto && typeof window.crypto.getRandomValues === "function") {
      window.crypto.getRandomValues(buf);
    } else {
      for (let i = 0; i < buf.length; i += 1) buf[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  const pinDigest = (pin, salt) => sha256Hex(`${salt}:${pin}`);
  SSA.sha256Hex = sha256Hex;
  SSA.PIN_MAX_FAILS = PIN_MAX_FAILS;

  // Native PIN vault (src-tauri/src/vault.rs): salt + digest + lockout verdict
  // come from Rust when the Tauri bridge is present. The JS copies below are
  // the browser-preview mirror only.
  async function makePinRecord(pin) {
    if (SSA.invoke) {
      try {
        const rec = await SSA.invoke("pin_make", { pin: String(pin || "").trim() });
        if (rec && typeof rec.salt === "string" && typeof rec.hash === "string") return rec;
      } catch (err) {
        return { error: String((err && err.message) || err || "Could not hash PIN.") };
      }
    }
    const value = String(pin || "").trim();
    if (!PIN_RE.test(value)) return { error: "PIN must be exactly 4 digits." };
    const salt = randomSalt();
    return { salt, hash: pinDigest(value, salt) };
  }
  SSA.pinRecord = makePinRecord;

  function lockMsFor(fails) {
    if (fails < PIN_MAX_FAILS) return 0;
    const tier = Math.min(5, Math.max(0, fails - PIN_MAX_FAILS));
    return Math.min(PIN_LOCK_MAX_MS, PIN_LOCK_BASE_MS * (2 ** tier));
  }

  function pinVerdictLocal(prof, pin, now) {
    const fails = Math.min(50, Math.max(0, Number(prof.pinFails) || 0));
    const lockUntil = Number(prof.pinLockUntil || 0);
    const lockLeft = Math.max(0, lockUntil - now);
    if (lockLeft > 0) {
      return { ok: false, locked: true, fails, lockUntil, waitMs: lockLeft, message: `Too many wrong attempts. Try again in ${Math.ceil(lockLeft / 1000)}s.` };
    }
    const expected = String(prof.pinHash || "");
    if (expected.length !== 64) return { ok: true, locked: false, fails: 0, lockUntil: 0, waitMs: 0, message: "" };
    const value = String(pin || "").trim();
    if (PIN_RE.test(value) && pinDigest(value, prof.pinSalt || "") === expected) {
      return { ok: true, locked: false, fails: 0, lockUntil: 0, waitMs: 0, message: "" };
    }
    const nextFails = Math.min(50, fails + 1);
    const wait = lockMsFor(nextFails);
    const nextLock = wait > 0 ? now + wait : 0;
    const locked = nextLock > now;
    let message;
    if (locked) {
      message = `Too many wrong attempts. Try again in ${Math.ceil(wait / 1000)}s.`;
    } else {
      const left = PIN_MAX_FAILS - (nextFails % PIN_MAX_FAILS);
      message = `Wrong PIN. ${left} attempt${left === 1 ? "" : "s"} left before a cooldown.`;
    }
    return { ok: false, locked, fails: nextFails, lockUntil: nextLock, waitMs: Math.max(0, nextLock - now), message };
  }

  function applyPinVerdict(prof, verdict) {
    prof.pinFails = verdict.ok ? 0 : Math.min(50, Number(verdict.fails) || 0);
    prof.pinLockUntil = verdict.ok ? 0 : Number(verdict.lockUntil) || 0;
    SSA.save();
    return verdict;
  }

  // ── state ────────────────────────────────────────────────────────────────

  function seedState() {
    const profiles = C.profiles.map((p, i) => sanitizeProfile({ ...p, avatar: i === 0 ? "avatars/avatar-5.svg" : "avatars/avatar-26.svg" }, p.id));
    const now = Date.now();
    return {
      version: 2,
      profiles,
      activeProfileId: profiles[0].id,
      progress: [],
      watchlist: [],
      ratings: [],
      likes: [],
      preferredAudio: "SUB",
      settings: {
        autoplayNext: true,
        skipIntro: true,
        skipRecap: true,
        subSize: "md",
        subColor: "#ffffff",
        subBackground: 60,
        volume: 0.9,
        muted: false,
        notifications: true,
      },
      notifications: [
        { id: "n-welcome", title: "Welcome to SSA", body: "Every anime, zero ads, no paywall. Search any title or browse the full catalog.", at: now - 3 * DAY, read: false },
        { id: "n-catalog", title: "Full catalog is live", body: "Thousands of series and films now load straight into SSA — including One Piece, Naruto, Demon Slayer and more.", at: now - 2 * DAY, read: false },
      ],
      reminders: [],
      prefs: {
        appearance: { ...DEFAULT_APPEARANCE },
        backdropSeed: 0,
      },
    };
  }

  function sanitizeProfile(raw, fallbackId) {
    const src = raw && typeof raw === "object" ? raw : {};
    const name = String(src.name || "")
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .trim()
      .slice(0, PROFILE_NAME_MAX) || "Viewer";
    let avatar = typeof src.avatar === "string" ? src.avatar : AVATARS[0];
    if (!AVATARS.includes(avatar) && !CUSTOM_AVATAR_RE.test(avatar)) avatar = AVATARS[0];
    const isKids = Boolean(src.isKids);
    // Salted SHA-256 PIN: plaintext `pin` is only accepted on input and is
    // never written back to state. `pin: null` explicitly clears the lock.
    const pinRaw = typeof src.pin === "string" ? src.pin.trim() : "";
    let pinSalt = typeof src.pinSalt === "string" && /^[0-9a-f]{16,64}$/.test(src.pinSalt) ? src.pinSalt : null;
    let pinHash = typeof src.pinHash === "string" && /^[0-9a-f]{64}$/.test(src.pinHash) ? src.pinHash : null;
    if (!pinHash) pinSalt = null;
    if (PIN_RE.test(pinRaw)) {
      pinSalt = randomSalt();
      pinHash = pinDigest(pinRaw, pinSalt);
    } else if (src.pin === null) {
      pinSalt = null;
      pinHash = null;
    }
    const pinFails = pinHash ? Math.min(50, Math.max(0, Math.floor(Number(src.pinFails) || 0))) : 0;
    const pinLockUntil = pinHash && Number.isFinite(Number(src.pinLockUntil)) && Number(src.pinLockUntil) > 0
      ? Math.min(Number(src.pinLockUntil), Date.now() + PIN_LOCK_MAX_MS)
      : 0;
    return {
      id: typeof src.id === "string" && src.id ? src.id : fallbackId || SSA.uid("p"),
      name,
      avatar,
      isKids,
      maxAgeRating: isKids ? Math.min(16, Math.max(0, Number(src.maxAgeRating) || 13)) : null,
      pinSalt,
      pinHash,
      pinFails,
      pinLockUntil,
    };
  }
  SSA.sanitizeProfile = sanitizeProfile;

  function normalizeAppearance(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    return {
      theme: THEME_IDS.includes(src.theme) ? src.theme : DEFAULT_APPEARANCE.theme,
      backdrop: BACKDROPS.includes(src.backdrop) ? src.backdrop : DEFAULT_APPEARANCE.backdrop,
      motion: src.motion !== false,
      glow: Math.min(100, Math.max(0, Number.isFinite(Number(src.glow)) ? Number(src.glow) : DEFAULT_APPEARANCE.glow)),
    };
  }
  SSA.normalizeAppearance = normalizeAppearance;

  function normalizeState(raw) {
    const base = seedState();
    if (!raw || typeof raw !== "object") return base;
    const prefs = raw.prefs && typeof raw.prefs === "object" ? raw.prefs : {};
    const rawProfiles = Array.isArray(raw.profiles) && raw.profiles.length ? raw.profiles : base.profiles;
    const seenIds = new Set();
    const profiles = rawProfiles.slice(0, MAX_PROFILES).map((p, i) => {
      const clean = sanitizeProfile(p, `p-${i + 1}`);
      while (seenIds.has(clean.id)) clean.id = SSA.uid("p");
      seenIds.add(clean.id);
      return clean;
    });
    const merged = {
      ...base,
      ...raw,
      settings: { ...base.settings, ...(raw.settings || {}) },
      profiles,
      progress: Array.isArray(raw.progress) ? raw.progress : base.progress,
      watchlist: Array.isArray(raw.watchlist) ? raw.watchlist : base.watchlist,
      ratings: Array.isArray(raw.ratings) ? raw.ratings : base.ratings,
      likes: Array.isArray(raw.likes)
        ? raw.likes.filter((row) => row && Number.isFinite(Number(row.animeId)) && typeof row.profile === "string")
        : base.likes,
      notifications: Array.isArray(raw.notifications) ? raw.notifications : base.notifications,
      reminders: Array.isArray(raw.reminders) ? raw.reminders : base.reminders,
      prefs: {
        ...prefs,
        appearance: normalizeAppearance(prefs.appearance),
        backdropSeed: Number.isFinite(Number(prefs.backdropSeed)) ? Number(prefs.backdropSeed) : 0,
      },
    };
    if (!merged.profiles.some((p) => p.id === merged.activeProfileId)) {
      merged.activeProfileId = merged.profiles[0].id;
    }
    if (!["SUB", "DUB"].includes(merged.preferredAudio)) merged.preferredAudio = "SUB";
    return merged;
  }

  SSA.defaultState = seedState;
  SSA.normalizeState = normalizeState;

  SSA.bootStorage = async () => {
    SSA.state = seedState();
    if (invoke) {
      SSA.storageBackend = "tauri";
      try {
        SSA.appInfo = await invoke("app_info");
      } catch (err) {
        console.warn("app_info failed", err);
      }
      try {
        const raw = await invoke("state_load");
        if (raw) SSA.state = normalizeState(JSON.parse(raw));
      } catch (err) {
        console.warn("state_load failed", err);
      }
    } else {
      SSA.storageBackend = "local";
      try {
        const raw = localStorage.getItem(LS_KEY);
        if (raw) SSA.state = normalizeState(JSON.parse(raw));
      } catch (err) {
        console.warn("local state load failed", err);
      }
    }
    applyProfile();
    SSA.applyAppearance();
    return SSA.state;
  };

  SSA.resetState = async () => {
    SSA.state = seedState();
    applyProfile();
    SSA.applyAppearance();
    await SSA.saveNow();
  };

  let saveTimer = null;
  SSA.saveNow = async () => {
    clearTimeout(saveTimer);
    saveTimer = null;
    const json = JSON.stringify(SSA.state);
    if (invoke) {
      try {
        await invoke("state_save", { json });
        return true;
      } catch (err) {
        console.warn("state_save failed", err);
        return false;
      }
    }
    try {
      localStorage.setItem(LS_KEY, json);
    } catch (_) { /* storage full — ignore */ }
    return true;
  };

  SSA.save = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { SSA.saveNow(); }, 350);
  };
  // Window close / reload can land inside the 350 ms debounce; flush it.
  window.addEventListener("pagehide", () => {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; SSA.saveNow(); }
  });

  function applyProfile() {
    const st = SSA.state;
    SSA.profile = st.profiles.find((p) => p.id === st.activeProfileId) || st.profiles[0];
  }
  SSA.applyProfile = applyProfile;

  SSA.setProfile = (id) => {
    const st = SSA.state;
    if (!st.profiles.some((p) => p.id === id)) return false;
    st.activeProfileId = id;
    applyProfile();
    SSA.save();
    return true;
  };

  // ── profile management (all local, sanitised at the boundary) ───────────

  SSA.createProfile = (input) => {
    const st = SSA.state;
    if (st.profiles.length >= MAX_PROFILES) return { ok: false, error: `Limit is ${MAX_PROFILES} profiles. Delete one first.` };
    const profile = sanitizeProfile({ ...(input || {}), id: SSA.uid("p") });
    if (st.profiles.some((p) => p.name.toLowerCase() === profile.name.toLowerCase())) {
      return { ok: false, error: "A profile with that name already exists." };
    }
    st.profiles.push(profile);
    SSA.save();
    return { ok: true, profile };
  };

  SSA.updateProfile = (id, patch) => {
    const st = SSA.state;
    const idx = st.profiles.findIndex((p) => p.id === id);
    if (idx < 0) return { ok: false, error: "Profile not found." };
    const current = st.profiles[idx];
    const next = sanitizeProfile({ ...current, ...(patch || {}), id: current.id }, current.id);
    const clash = st.profiles.some((p) => p.id !== id && p.name.toLowerCase() === next.name.toLowerCase());
    if (clash) return { ok: false, error: "A profile with that name already exists." };
    st.profiles[idx] = next;
    if (st.activeProfileId === id) applyProfile();
    SSA.save();
    return { ok: true, profile: next };
  };

  SSA.deleteProfile = (id) => {
    const st = SSA.state;
    if (st.profiles.length <= 1) return { ok: false, error: "Keep at least one profile." };
    const idx = st.profiles.findIndex((p) => p.id === id);
    if (idx < 0) return { ok: false, error: "Profile not found." };
    st.profiles.splice(idx, 1);
    st.watchlist = st.watchlist.filter((w) => w.profile !== id);
    st.ratings = st.ratings.filter((r) => r.profile !== id);
    delete st.prefs[`progress:${id}`];
    delete st.prefs[`comments:${id}`];
    if (st.activeProfileId === id) {
      st.activeProfileId = st.profiles[0].id;
      applyProfile();
    }
    SSA.save();
    return { ok: true };
  };

  // ── profile PIN (salted hash + escalating lockout) ─────────────────────

  SSA.hasPin = (profile) => Boolean(profile && typeof profile.pinHash === "string" && profile.pinHash.length === 64);

  SSA.setPin = (profileId, pin) => {
    const prof = SSA.state.profiles.find((p) => p.id === profileId);
    if (!prof) return { ok: false, error: "Profile not found." };
    const value = String(pin || "").trim();
    if (!PIN_RE.test(value)) return { ok: false, error: "PIN must be exactly 4 digits." };
    prof.pinSalt = randomSalt();
    prof.pinHash = pinDigest(value, prof.pinSalt);
    prof.pinFails = 0;
    prof.pinLockUntil = 0;
    SSA.save();
    return { ok: true };
  };

  SSA.clearPin = (profileId) => {
    const prof = SSA.state.profiles.find((p) => p.id === profileId);
    if (!prof) return { ok: false, error: "Profile not found." };
    prof.pinSalt = null;
    prof.pinHash = null;
    prof.pinFails = 0;
    prof.pinLockUntil = 0;
    SSA.save();
    return { ok: true };
  };

  /** Browser-preview mirror of vault::pin_check (synchronous). */
  SSA.verifyPin = (profileId, pin) => {
    const prof = SSA.state.profiles.find((p) => p.id === profileId);
    if (!prof) return { ok: false, message: "Profile not found." };
    if (!SSA.hasPin(prof)) return { ok: true };
    return applyPinVerdict(prof, pinVerdictLocal(prof, pin, Date.now()));
  };

  /** Native check: Rust compares the digest and computes the lockout. */
  SSA.verifyPinRust = async (profileId, pin) => {
    const prof = SSA.state.profiles.find((p) => p.id === profileId);
    if (!prof) return { ok: false, message: "Profile not found." };
    if (!SSA.hasPin(prof)) return { ok: true };
    if (SSA.invoke) {
      try {
        const v = await SSA.invoke("pin_check", {
          pin: String(pin || "").trim(),
          salt: String(prof.pinSalt || ""),
          expected: String(prof.pinHash || ""),
          fails: Number(prof.pinFails) || 0,
          lockUntil: Number(prof.pinLockUntil) || 0,
          now: Date.now(),
        });
        if (v && typeof v.ok === "boolean") return applyPinVerdict(prof, v);
      } catch (_) { /* fall back to the JS mirror */ }
    }
    return applyPinVerdict(prof, pinVerdictLocal(prof, pin, Date.now()));
  };

  /** Salted digest from Rust (vault::pin_make); falls back to the JS mirror. */
  SSA.setPinAsync = async (profileId, pin) => {
    const prof = SSA.state.profiles.find((p) => p.id === profileId);
    if (!prof) return { ok: false, error: "Profile not found." };
    const rec = await makePinRecord(pin);
    if (!rec || rec.error) return { ok: false, error: (rec && rec.error) || "PIN must be exactly 4 digits." };
    prof.pinSalt = rec.salt;
    prof.pinHash = rec.hash;
    prof.pinFails = 0;
    prof.pinLockUntil = 0;
    SSA.save();
    return { ok: true };
  };

  // ── appearance: theme (solid/glass/gradient) + backdrop overlay ─────────

  SSA.getAppearance = () => {
    const st = SSA.state;
    if (!st.prefs.appearance) st.prefs.appearance = { ...DEFAULT_APPEARANCE };
    return st.prefs.appearance;
  };

  SSA.getTheme = (id) => THEMES.find((t) => t.id === id) || THEMES[0] || null;

  SSA.applyAppearance = () => {
    if (!SSA.state) return;
    const look = normalizeAppearance(SSA.getAppearance());
    const theme = SSA.getTheme(look.theme) || { id: "dark", scheme: "dark", glass: false, accent: "#f47521", bg: ["#0a0a0c", "#141416", "#0a0a0c"] };
    const root = document.documentElement;
    root.dataset.theme = theme.id;
    root.dataset.scheme = theme.scheme || "dark";
    root.dataset.glass = String(Boolean(theme.glass));
    root.dataset.backdrop = look.backdrop;
    root.dataset.motion = look.motion ? "on" : "off";
    root.style.colorScheme = theme.scheme === "light" ? "light" : "dark";
    root.style.setProperty("--user-glow", String(look.glow / 100));
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme.bg[1]);
    SSA.currentTheme = theme;
    SSA.currentAppearance = look;
  };

  SSA.setTheme = (id) => {
    const theme = SSA.getTheme(id);
    if (!theme) return false;
    SSA.getAppearance().theme = theme.id;
    SSA.applyAppearance();
    SSA.save();
    return true;
  };
  SSA.setAppearance = (patch) => {
    const next = normalizeAppearance({ ...SSA.getAppearance(), ...(patch || {}) });
    SSA.state.prefs.appearance = next;
    SSA.applyAppearance();
    SSA.save();
    return next;
  };
  SSA.cycleTheme = (direction = 1) => {
    if (!THEME_IDS.length) return null;
    const cur = THEME_IDS.indexOf(SSA.getAppearance().theme);
    const next = THEME_IDS[(cur + direction + THEME_IDS.length) % THEME_IDS.length];
    SSA.setTheme(next);
    return next;
  };

  SSA.isKids = () => Boolean(SSA.profile && SSA.profile.isKids);

  SSA.kidsCanWatch = (anime) => {
    if (!anime) return false;
    if (!SSA.isKids()) return true;
    const cap = Number(SSA.profile.maxAgeRating || 13);
    return Number(anime.ageRank || 13) <= cap;
  };

  // The live AniList catalog is the catalog. Static seed rows only exist for
  // legacy state migration and offline snapshots.
  SSA.visibleAnime = () => {
    const live = SSA.live && typeof SSA.live.list === "function" ? SSA.live.list() : [];
    return live.filter((a) => SSA.kidsCanWatch(a));
  };

  // ── catalog lookups (slug is the single source of truth for routing) ────

  const bySlug = new Map(C.anime.map((a) => [a.slug, a]));
  const byId = new Map(C.anime.map((a) => [a.id, a]));

  SSA.getAnimeBySlug = (slug) => {
    const key = String(slug || "").trim();
    const live = SSA.live && SSA.live.bySlug(key);
    return live || bySlug.get(key) || null;
  };
  SSA.getAnimeById = (id) => {
    const live = SSA.live && SSA.live.byId(id);
    return live || byId.get(Number(id)) || null;
  };

  SSA.getEpisode = (anime, seasonNumber, episodeNumber) => {
    if (!anime || !Array.isArray(anime.seasons)) return null;
    const season = anime.seasons.find((s) => s.number === Number(seasonNumber));
    if (!season) return null;
    return season.episodes.find((e) => e.number === Number(episodeNumber)) || null;
  };

  const epIndex = new Map(); // episodeId -> { anime, season, episode }
  for (const anime of C.anime) {
    for (const season of anime.seasons) {
      for (const episode of season.episodes) {
        epIndex.set(episode.id, { anime, season, episode });
      }
    }
  }
  SSA.getEpisodeById = (id) => {
    const live = SSA.live && SSA.live.episodeById(id);
    return live || epIndex.get(Number(id)) || null;
  };
  SSA.allEpisodeIds = () => epIndex;

  SSA.episodeLabel = (season, episode) => `S${season} E${episode}`;

  SSA.nextEpisode = (anime, seasonNumber, episodeNumber) => {
    if (!anime) return null;
    const seasons = anime.seasons;
    let si = seasons.findIndex((s) => s.number === Number(seasonNumber));
    if (si < 0) return null;
    for (let i = si; i < seasons.length; i += 1) {
      const list = seasons[i].episodes;
      if (i === si) {
        const idx = list.findIndex((e) => e.number === Number(episodeNumber));
        if (idx >= 0 && idx + 1 < list.length) return { season: list[idx + 1].season, episode: list[idx + 1] };
      } else if (list.length) {
        return { season: list[0].season, episode: list[0] };
      }
    }
    return null;
  };

  SSA.prevEpisode = (anime, seasonNumber, episodeNumber) => {
    if (!anime) return null;
    const seasons = anime.seasons;
    const si = seasons.findIndex((s) => s.number === Number(seasonNumber));
    if (si < 0) return null;
    const list = seasons[si].episodes;
    const idx = list.findIndex((e) => e.number === Number(episodeNumber));
    if (idx > 0) return { season: list[idx - 1].season, episode: list[idx - 1] };
    if (si > 0 && seasons[si - 1].episodes.length) {
      const prevList = seasons[si - 1].episodes;
      return { season: prevList[prevList.length - 1].season, episode: prevList[prevList.length - 1] };
    }
    return null;
  };

  // ── progress helpers (per active profile via prefs key) ─────────────────

  SSA.progressKey = () => `progress:${SSA.profile.id}`;

  SSA.getProgress = (animeId) => {
    const key = SSA.progressKey();
    const bucket = SSA.state.prefs[key] || {};
    return bucket[animeId] || null;
  };

  SSA.saveProgress = (animeId, episodeId, positionSec, durationSec) => {
    const st = SSA.state;
    const key = SSA.progressKey();
    const bucket = st.prefs[key] || (st.prefs[key] = {});
    const completed = durationSec > 0 && positionSec / durationSec >= COMPLETE_RATIO;
    const anime = SSA.getAnimeById(animeId);
    const epRef = SSA.getEpisodeById(episodeId);
    const ep = epRef && epRef.episode ? epRef.episode : null;
    const row = {
      animeId: Number(animeId),
      episodeId: Number(episodeId),
      positionSec: completed ? durationSec : Math.max(0, positionSec),
      durationSec: Number(durationSec),
      completed,
      updatedAt: Date.now(),
      // Snapshot so Continue Watching still renders before live metadata reloads.
      anime: anime ? {
        id: anime.id, slug: anime.slug, title: anime.title, poster: anime.poster, banner: anime.banner,
        year: anime.year, formatLabel: anime.formatLabel, ratingAvg: anime.ratingAvg, genres: (anime.genres || []).slice(0, 3),
        ageRating: anime.ageRating, ageRank: anime.ageRank, palette: anime.palette,
      } : null,
      episode: ep ? { id: ep.id, number: ep.number, season: ep.season, title: ep.title, thumb: ep.thumb, durationSec: ep.durationSec } : null,
    };
    bucket[animeId] = row;
    st.progress = st.progress.filter((r) => Number(r.animeId) !== Number(animeId));
    st.progress.unshift(row);
    SSA.save();
    return row;
  };

  // Progress rows may reference live titles; rebuild the ref from the snapshot
  // when the anime is not in memory yet.
  function progressRef(row) {
    const ref = SSA.getEpisodeById(row.episodeId);
    if (ref) return ref;
    if (row.anime && row.episode) {
      const anime = { ...row.anime, seasons: [{ number: row.episode.season || 1, episodes: [row.episode] }] };
      if (SSA.live && typeof SSA.live.rememberSnapshot === "function") SSA.live.rememberSnapshot(anime);
      return { anime, season: { number: row.episode.season || 1 }, episode: row.episode };
    }
    return null;
  }

  SSA.continueList = () => {
    const st = SSA.state;
    const key = SSA.progressKey();
    const bucket = st.prefs[key];
    const rows = bucket ? Object.values(bucket) : st.progress;
    return rows
      .filter((r) => {
        const ref = progressRef(r);
        return ref && SSA.kidsCanWatch(ref.anime) && !r.completed;
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((r) => ({ ...r, ref: progressRef(r) }))
      .filter((r) => r.ref);
  };

  SSA.historyList = () => {
    const key = SSA.progressKey();
    const bucket = SSA.state.prefs[key];
    const rows = bucket ? Object.values(bucket) : SSA.state.progress;
    return rows
      .map((r) => {
        const ref = progressRef(r);
        return ref && SSA.kidsCanWatch(ref.anime) ? { ...r, ref } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  };

  // ── watchlist / ratings (per profile) ───────────────────────────────────

  SSA.watchlistRows = () =>
    SSA.state.watchlist.filter((w) => {
      const anime = SSA.getAnimeById(w.animeId);
      return anime && SSA.kidsCanWatch(anime) && w.profile === SSA.profile.id;
    });

  // ── likes (per profile, independent of watchlist status) ────────────────

  SSA.isLiked = (animeId) =>
    SSA.state.likes.some((row) => Number(row.animeId) === Number(animeId) && row.profile === SSA.profile.id);

  SSA.toggleLike = (animeId) => {
    const st = SSA.state;
    const liked = SSA.isLiked(animeId);
    if (liked) {
      st.likes = st.likes.filter((row) => !(Number(row.animeId) === Number(animeId) && row.profile === SSA.profile.id));
    } else {
      const anime = SSA.getAnimeById(animeId);
      st.likes.push({
        animeId: Number(animeId),
        profile: SSA.profile.id,
        addedAt: Date.now(),
        meta: anime ? {
          id: anime.id, slug: anime.slug, title: anime.title, poster: anime.poster, banner: anime.banner,
          year: anime.year, formatLabel: anime.formatLabel, ratingAvg: anime.ratingAvg, genres: (anime.genres || []).slice(0, 3),
          ageRating: anime.ageRating, ageRank: anime.ageRank, palette: anime.palette,
        } : null,
      });
    }
    SSA.save();
    return !liked;
  };

  SSA.likeCount = (animeId) => SSA.state.likes.filter((row) => Number(row.animeId) === Number(animeId)).length;

  SSA.likedRows = () =>
    SSA.state.likes
      .filter((row) => row.profile === SSA.profile.id)
      .sort((a, b) => b.addedAt - a.addedAt)
      .map((row) => {
        let anime = SSA.getAnimeById(row.animeId);
        if (!anime && row.meta) {
          anime = { ...row.meta, seasons: [] };
          if (SSA.live) {
            SSA.live.remember(row.meta);
            anime = SSA.getAnimeById(row.animeId);
          }
        }
        return { ...row, anime };
      })
      .filter((row) => row.anime && SSA.kidsCanWatch(row.anime));

  SSA.watchlistStatus = (animeId) => {
    const row = SSA.state.watchlist.find((w) => Number(w.animeId) === Number(animeId) && w.profile === SSA.profile.id);
    return row ? row.status : null;
  };

  SSA.setWatchlistStatus = (animeId, status) => {
    const st = SSA.state;
    const idx = st.watchlist.findIndex((w) => Number(w.animeId) === Number(animeId) && w.profile === SSA.profile.id);
    if (idx >= 0) st.watchlist.splice(idx, 1);
    if (status) st.watchlist.push({ animeId: Number(animeId), status, profile: SSA.profile.id, addedAt: Date.now() });
    SSA.save();
    return status;
  };

  SSA.toggleWatchlist = (animeId) => {
    const cur = SSA.watchlistStatus(animeId);
    const next = cur ? null : "PLANNED";
    SSA.setWatchlistStatus(animeId, next);
    return next;
  };

  SSA.getRating = (animeId) => {
    const row = SSA.state.ratings.find((r) => Number(r.animeId) === Number(animeId) && r.profile === SSA.profile.id);
    if (row) return row.score;
    const legacy = SSA.state.ratings.find((r) => Number(r.animeId) === Number(animeId) && !r.profile);
    return legacy ? legacy.score : 0;
  };

  SSA.setRating = (animeId, score) => {
    const st = SSA.state;
    st.ratings = st.ratings.filter((r) => !(Number(r.animeId) === Number(animeId) && r.profile === SSA.profile.id));
    if (score > 0) st.ratings.push({ animeId: Number(animeId), score, profile: SSA.profile.id });
    SSA.save();
    return score;
  };

  // ── audio preference ─────────────────────────────────────────────────────

  SSA.audioModes = (anime) => (anime && anime.dubbed ? ["SUB", "DUB"] : ["SUB"]);

  SSA.canDub = (anime) => Boolean(anime && anime.dubbed);

  /** Explicit ?audio wins, then the sticky preferredAudio, with SUB fallback. */
  SSA.resolveAudio = (anime, explicit) => {
    const modes = SSA.audioModes(anime);
    const requested = explicit || SSA.state.preferredAudio || "SUB";
    const mode = modes.includes(requested) ? requested : "SUB";
    return { mode, requested, fallback: mode !== requested };
  };

  SSA.setPreferredAudio = (mode) => {
    if (!["SUB", "DUB"].includes(mode)) return;
    SSA.state.preferredAudio = mode;
    SSA.save();
  };

  // ── streams ──────────────────────────────────────────────────────────────

  SSA.streamUrlFor = (anime, audioMode) => {
    if (!anime) return "";
    // Live titles carry a resolved stream set by SSA.live.resolveStream().
    if (anime.streamUrl) {
      if (SSA.appInfo && SSA.appInfo.relay_ready && SSA.appInfo.relay_base && !String(anime.streamUrl).startsWith(SSA.appInfo.relay_base)) {
        const token = SSA.appInfo.relay_token ? `&t=${encodeURIComponent(SSA.appInfo.relay_token)}` : "";
        return `${SSA.appInfo.relay_base}/hls?u=${encodeURIComponent(anime.streamUrl)}${token}`;
      }
      return anime.streamUrl;
    }
    const raw = anime.streamUrl || "";
    let url = "";
    try {
      const parsedTarget = new URL(raw, "https://test-streams.mux.dev/");
      if (parsedTarget.protocol === "https:") url = parsedTarget.href;
    } catch (_) {
      return "";
    }
    if (!url) return "";
    if (SSA.appInfo && SSA.appInfo.relay_ready && SSA.appInfo.relay_base) {
      const token = SSA.appInfo.relay_token ? `&t=${encodeURIComponent(SSA.appInfo.relay_token)}` : "";
      return `${SSA.appInfo.relay_base}/hls?u=${encodeURIComponent(url)}${token}`;
    }
    return url;
  };

  SSA.prefetchStream = (anime) => {
    if (!anime || !SSA.appInfo.relay_ready) return;
    try {
      const url = SSA.streamUrlFor(anime);
      if (window.fetch) fetch(url, { mode: "cors" }).catch(() => {});
    } catch (_) { /* non-fatal */ }
  };

  // ── notifications ────────────────────────────────────────────────────────

  SSA.notify = (title, body) => {
    const st = SSA.state;
    st.notifications.unshift({ id: SSA.uid("n"), title, body, at: Date.now(), read: false });
    if (st.notifications.length > 40) st.notifications.length = 40;
    SSA.save();
  };
  SSA.unreadCount = () => SSA.state.notifications.filter((n) => !n.read).length;

  // ── Rust core: taste engine + search ranking (engine.rs) ─────────────────

  const engineNum = (value, fallback = 0) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  };

  /** Compact row the Rust engine understands; big fields stay out of the IPC. */
  function liteAnime(anime) {
    return {
      id: engineNum(anime.id),
      title: String(anime.title || ""),
      altTitles: Array.isArray(anime.altTitles) ? anime.altTitles.map(String) : [],
      genres: Array.isArray(anime.genres) ? anime.genres.map(String) : [],
      studio: anime.studio ? String(anime.studio) : "",
      year: engineNum(anime.year),
      score: engineNum(anime.score, engineNum(anime.ratingAvg) * 10),
      popularity: engineNum(anime.popularity),
      format: anime.format ? String(anime.format) : "",
      ageRank: engineNum(anime.ageRank, 13),
      synopsis: String(anime.synopsis || "").slice(0, 600),
    };
  }

  /** Ask the Rust engine for insights + ranked recommendations for the active profile. */
  SSA.tasteReport = async (opts = {}) => {
    if (!SSA.invoke || !SSA.state || !SSA.profile) return null;
    const st = SSA.state;
    const profile = SSA.profile;
    const pool = SSA.visibleAnime();
    const seen = new Set();
    const catalog = [];
    for (const a of pool) {
      if (!a || seen.has(a.id) || a.shallow) continue;
      seen.add(a.id);
      catalog.push(liteAnime(a));
    }
    const kids = Boolean(profile.isKids);
    const known = [];
    for (const row of SSA.likedRows()) known.push(engineNum(row.animeId));
    for (const row of SSA.watchlistRows()) known.push(engineNum(row.animeId));
    for (const row of st.ratings || []) if (row.profile === profile.id) known.push(engineNum(row.animeId));
    if (opts.knownIds) for (const id of opts.knownIds) known.push(engineNum(id));
    const bucket = (st.prefs && st.prefs[`progress:${profile.id}`]) || {};
    for (const key of Object.keys(bucket)) known.push(engineNum(key));
    try {
      return await SSA.invoke("taste_engine", {
        state: st,
        profileId: profile.id,
        kidsCap: kids ? engineNum(profile.maxAgeRating, 13) : null,
        catalog,
        knownIds: known.filter((n) => n > 0),
        limit: Math.max(1, Math.min(40, engineNum(opts.limit, 18))),
      });
    } catch (_) {
      return null;
    }
  };

  /** Rust search scoring over the visible catalog; null when unavailable. */
  SSA.searchRankRust = async (query, pool) => {
    const q = String(query || "").trim();
    if (!SSA.invoke || !q) return null;
    const list = (pool || SSA.visibleAnime()).map(liteAnime);
    try {
      const hits = await SSA.invoke("search_rank", { query: q, catalog: list });
      return Array.isArray(hits) ? hits : null;
    } catch (_) {
      return null;
    }
  };

  // ── toast ────────────────────────────────────────────────────────────────

  SSA.toast = (message, kind = "info") => {
    const root = document.getElementById("toast-root");
    if (!root) return;
    const el = document.createElement("div");
    el.className = `toast ${kind === "error" ? "is-error" : kind === "success" ? "is-success" : ""}`;
    const icon = kind === "error" ? "info" : kind === "success" ? "check" : "info";
    el.innerHTML = `${SSA.ic(icon, "toast__icon")}<div>${esc(message)}</div>`;
    root.appendChild(el);
    setTimeout(() => {
      el.style.transition = "opacity .25s ease, transform .25s ease";
      el.style.opacity = "0";
      el.style.transform = "translateY(8px)";
      setTimeout(() => el.remove(), 260);
    }, 2600);
  };

  // ── modal ────────────────────────────────────────────────────────────────

  SSA.modal = ({ title, sub = "", body = "", actions = [], wide = false, onMount = null }) => {
    const root = document.getElementById("modal-root");
    root.innerHTML = `
      <div class="modal-backdrop" data-modal-backdrop>
        <div class="modal ${wide ? "modal--wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
          <div class="modal__head">
            <div><h2>${esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ""}</div>
            <button class="icon-btn" data-modal-close aria-label="Close">${SSA.ic("close")}</button>
          </div>
          <div class="modal__body">${body}</div>
          <div class="modal__actions">
            ${actions.map((a, i) => `<button class="btn ${a.cls || "btn--secondary"}" data-action-idx="${i}">${esc(a.label)}</button>`).join("")}
          </div>
        </div>
      </div>`;
    const close = () => { root.innerHTML = ""; };
    SSA.closeModal = close;
    root.querySelector("[data-modal-backdrop]").addEventListener("mousedown", (e) => {
      if (e.target === e.currentTarget) close();
    });
    root.querySelector("[data-modal-close]").addEventListener("click", close);
    actions.forEach((a, i) => {
      const btn = root.querySelector(`[data-action-idx="${i}"]`);
      if (btn) btn.addEventListener("click", () => a.onClick && a.onClick({ close, root }));
    });
    if (onMount) onMount({ root, close });
    return { root, close };
  };

  SSA.confirm = (title, sub, confirmLabel, onConfirm) => {
    SSA.modal({
      title,
      sub,
      actions: [
        { label: "Cancel", cls: "btn--ghost" },
        { label: confirmLabel || "Confirm", cls: "btn--primary", onClick: ({ close }) => { close(); onConfirm && onConfirm(); } },
      ],
    });
  };

  // ── router ───────────────────────────────────────────────────────────────

  SSA.parseHash = () => {
    const raw = (location.hash || "#/").replace(/^#\/?/, "");
    const [pathPart, queryPart = ""] = raw.split("?");
    const parts = pathPart.split("/").filter(Boolean).map((p) => {
      try { return decodeURIComponent(p); } catch (_) { return p; }
    });
    const query = {};
    for (const pair of queryPart.split("&")) {
      if (!pair) continue;
      const [k, v = ""] = pair.split("=");
      try { query[decodeURIComponent(k)] = decodeURIComponent(v); } catch (_) { query[k] = v; }
    }
    return { route: parts[0] || "home", parts, query };
  };

  SSA.navigate = (hash) => {
    const next = hash.startsWith("#") ? hash : `#${hash.startsWith("/") ? "" : "/"}${hash}`;
    if (location.hash === next) {
      window.dispatchEvent(new CustomEvent(ROUTE_CHANGE));
    } else {
      location.hash = next;
    }
  };

  SSA.onRoute = (handler) => {
    const fire = () => handler(SSA.parseHash());
    window.addEventListener("hashchange", fire);
    window.addEventListener(ROUTE_CHANGE, fire);
    fire();
  };
})();
