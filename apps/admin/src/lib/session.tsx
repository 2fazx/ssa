"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { UserDTO } from "@ssa/shared";
import { api } from "./client-api";

interface AdminSessionValue {
  user: UserDTO | null;
  loading: boolean;
  error: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AdminSessionContext = createContext<AdminSessionValue | null>(null);

export function AdminSessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const { user: me } = await api.me();
      if (me.role !== "ADMIN") {
        setUser(null);
        setError("This account does not have administrator access.");
        return;
      }
      setUser(me);
    } catch (cause) {
      setUser(null);
      const message = (cause as Error).message;
      if (message && !/401|unauthori[sz]ed|not signed/i.test(message)) setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Access tokens are short-lived; refresh once on mount and every 12 minutes.
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const { user: me } = await api.refresh();
        if (!alive) return;
        if (me.role === "ADMIN") setUser(me);
      } catch {
        // The cookie may be gone; load() decides what the UI shows.
      }
    };
    const timer = window.setInterval(() => void tick(), 12 * 60_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    setError(null);
    const { user: me } = await api.login({ email, password });
    if (me.role !== "ADMIN") {
      await api.logout().catch(() => undefined);
      throw new Error("This account does not have administrator access.");
    }
    setUser(me);
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Still drop local state.
    }
    setUser(null);
  }, []);

  const value = useMemo<AdminSessionValue>(
    () => ({ user, loading, error, signIn, signOut, refresh: load }),
    [user, loading, error, signIn, signOut, load]
  );

  return <AdminSessionContext.Provider value={value}>{children}</AdminSessionContext.Provider>;
}

export function useAdminSession(): AdminSessionValue {
  const context = useContext(AdminSessionContext);
  if (!context) throw new Error("useAdminSession must be used inside AdminSessionProvider");
  return context;
}
