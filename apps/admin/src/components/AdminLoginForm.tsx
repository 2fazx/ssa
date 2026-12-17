"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAdminSession } from "@/lib/session";

export function AdminLoginForm({ initialError }: { initialError?: string | null }) {
  const router = useRouter();
  const { signIn } = useAdminSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await signIn(email.trim(), password);
      router.replace("/");
    } catch (cause) {
      setError((cause as Error).message || "Could not sign in");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="adm-login">
      <div className="adm-login__card">
        <div className="adm-row">
          <span className="adm-brand__mark" aria-hidden="true">
            SSA
          </span>
          <div>
            <div className="adm-login__title">Admin sign in</div>
            <div className="adm-login__sub">Administrator accounts only.</div>
          </div>
        </div>

        <form className="adm-col" onSubmit={submit} noValidate>
          <div className="adm-field">
            <label htmlFor="admin-email">Email</label>
            <input
              id="admin-email"
              className="adm-input"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
            />
          </div>
          <div className="adm-field">
            <label htmlFor="admin-password">Password</label>
            <input
              id="admin-password"
              className="adm-input"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Your password"
            />
          </div>
          {error ? (
            <p className="adm-error" role="alert">
              {error}
            </p>
          ) : null}
          <button type="submit" className="adm-btn adm-btn--primary" disabled={busy || !email || !password} style={{ height: 42 }}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>

        <span className="adm-hint">
          Admin accounts are provisioned on the server; there are no default credentials in the client.
        </span>

        <a href="/" className="adm-hint" style={{ color: "var(--ssa-orange)", fontWeight: 700 }}>
          ← Back to SSA
        </a>
      </div>
    </div>
  );
}
