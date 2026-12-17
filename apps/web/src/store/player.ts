"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AudioMode, PlaybackSettings } from "@ssa/shared";

export interface PlayerPrefs extends PlaybackSettings {
  theaterMode: boolean;
  /** Last audio track the viewer picked. Dubs win over SUB whenever the title has one. */
  preferredAudio: AudioMode;
}

const DEFAULTS: PlayerPrefs = {
  preferredAudio: "SUB",
  autoplay: true,
  skipIntro: false,
  subtitleLang: null,
  subtitleSize: "M",
  subtitleColor: "#ffffff",
  subtitleBackground: 0.5,
  subtitleEdge: "outline",
  qualityCap: "auto",
  volume: 1,
  muted: false,
  theaterMode: false
};

interface PlayerStore extends PlayerPrefs {
  hydrated: boolean;
  set: <K extends keyof PlayerPrefs>(key: K, value: PlayerPrefs[K]) => void;
  patch: (values: Partial<PlayerPrefs>) => void;
  toggleAutoplay: () => void;
  toggleSkipIntro: () => void;
  toggleMuted: () => void;
  toggleTheater: () => void;
  reset: () => void;
}

export const usePlayerPrefs = create<PlayerStore>()(
  persist(
    (set, get) => ({
      ...DEFAULTS,
      hydrated: false,
      set: (key, value) => set({ [key]: value } as Partial<PlayerStore>),
      patch: (values) => set(values as Partial<PlayerStore>),
      toggleAutoplay: () => set({ autoplay: !get().autoplay }),
      toggleSkipIntro: () => set({ skipIntro: !get().skipIntro }),
      toggleMuted: () => set({ muted: !get().muted }),
      toggleTheater: () => set({ theaterMode: !get().theaterMode }),
      reset: () => set({ ...DEFAULTS })
    }),
    {
      name: "ssa.playerPrefs",
      partialize: (state) => {
        const { hydrated: _hydrated, ...rest } = state;
        const { set: _set, patch: _patch, toggleAutoplay: _a, toggleSkipIntro: _b, toggleMuted: _c, toggleTheater: _d, reset: _e, ...prefs } = rest;
        return prefs;
      },
      onRehydrateStorage: () => () => {
        usePlayerPrefs.setState({ hydrated: true });
      }
    }
  )
);

export const PLAYER_DEFAULTS = DEFAULTS;
