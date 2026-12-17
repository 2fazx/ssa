"use client";

import { create } from "zustand";

interface UiStore {
  searchOpen: boolean;
  mobileNavOpen: boolean;
  sidebarOpen: boolean;
  openSearch: () => void;
  closeSearch: () => void;
  toggleSearch: () => void;
  toggleMobileNav: (open?: boolean) => void;
  toggleSidebar: (open?: boolean) => void;
}

export const useUi = create<UiStore>((set, get) => ({
  searchOpen: false,
  mobileNavOpen: false,
  sidebarOpen: false,
  openSearch: () => set({ searchOpen: true, mobileNavOpen: false }),
  closeSearch: () => set({ searchOpen: false }),
  toggleSearch: () => set({ searchOpen: !get().searchOpen, mobileNavOpen: false }),
  toggleMobileNav: (open) => set({ mobileNavOpen: open ?? !get().mobileNavOpen }),
  toggleSidebar: (open) => set({ sidebarOpen: open ?? !get().sidebarOpen })
}));
