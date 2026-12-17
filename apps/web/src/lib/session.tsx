"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";
import type { ProfileDTO, UserDTO } from "@ssa/shared";
import { api } from "./client-api";

const PROFILE_KEY = "ssa.activeProfile";

interface SessionContextValue {
  user: UserDTO | null;
  profile: ProfileDTO | null;
  profiles: ProfileDTO[];
  loading: boolean;
  error: string | null;
  signIn: (email: string, password: string) => Promise<UserDTO>;
  signUp: (email: string, password: string, displayName: string, acceptTerms: boolean) => Promise<UserDTO>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  setActiveProfile: (profileId: string) => void;
  updateUser: (user: UserDTO) => void;
  needsProfile: boolean;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDTO | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const booted = useRef(false);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    const stored = typeof window !== "undefined" ? window.localStorage.getItem(PROFILE_KEY) : null;
    setActiveId(stored);
    void api
      .me()
      .then(({ user: next }) => {
        setUser(next);
        setError(null);
        const candidate = stored && next.profiles.some((profile) => profile.id === stored) ? stored : null;
        if (!candidate && next.profiles.length > 0) {
          setActiveId(next.profiles[0]!.id);
        }
      })
      .catch(() => {
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (activeId) window.localStorage.setItem(PROFILE_KEY, activeId);
    else window.localStorage.removeItem(PROFILE_KEY);
  }, [activeId]);

  const profiles = user?.profiles ?? [];
  const profile = useMemo(() => profiles.find((entry) => entry.id === activeId) ?? null, [profiles, activeId]);

  const signIn = useCallback(async (email: string, password: string) => {
    setError(null);
    try {
      const { user: next } = await api.login({ email, password });
      setUser(next);
      const stored = typeof window !== "undefined" ? window.localStorage.getItem(PROFILE_KEY) : null;
      const candidate = stored && next.profiles.some((entry) => entry.id === stored) ? stored : next.profiles[0]?.id ?? null;
      setActiveId(candidate);
      return next;
    } catch (cause) {
      const message = (cause as Error).message || "Could not sign in";
      setError(message);
      throw cause;
    }
  }, []);

  const signUp = useCallback(async (email: string, password: string, displayName: string, acceptTerms: boolean) => {
    setError(null);
    if (!acceptTerms) throw new Error("You must accept the Terms of Service to create an account.");
    try {
      const { user: next } = await api.signup({ email, password, displayName, acceptTerms: true });
      setUser(next);
      setActiveId(next.profiles[0]?.id ?? null);
      return next;
    } catch (cause) {
      const message = (cause as Error).message || "Could not create the account";
      setError(message);
      throw cause;
    }
  }, []);

  const signOut = useCallback(async () => {
    await api.logout().catch(() => undefined);
    setUser(null);
    setActiveId(null);
    if (typeof window !== "undefined") window.localStorage.removeItem(PROFILE_KEY);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const { user: next } = await api.me();
      setUser(next);
      setError(null);
    } catch {
      setUser(null);
    }
  }, []);

  const setActiveProfile = useCallback((profileId: string) => {
    setActiveId(profileId);
  }, []);

  const updateUser = useCallback((next: UserDTO) => {
    setUser(next);
    if (next.profiles.length > 0) {
      setActiveId((current) =>
        current && next.profiles.some((profile) => profile.id === current) ? current : next.profiles[0]!.id
      );
    } else {
      setActiveId(null);
    }
  }, []);

  const value = useMemo<SessionContextValue>(
    () => ({
      user,
      profile,
      profiles,
      loading,
      error,
      signIn,
      signUp,
      signOut,
      refresh,
      setActiveProfile,
      updateUser,
      needsProfile: Boolean(user && user.profiles.length > 0 && !profile)
    }),
    [user, profile, profiles, loading, error, signIn, signUp, signOut, refresh, setActiveProfile, updateUser]
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const context = useContext(SessionContext);
  if (!context) {
    return {
      user: null,
      profile: null,
      profiles: [],
      loading: false,
      error: null,
      signIn: async () => {
        throw new Error("Session provider missing");
      },
      signUp: async () => {
        throw new Error("Session provider missing");
      },
      signOut: async () => undefined,
      refresh: async () => undefined,
      setActiveProfile: () => undefined,
      updateUser: () => undefined,
      needsProfile: false
    };
  }
  return context;
}
