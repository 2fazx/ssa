"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useSession } from "@/lib/session";

function safeNext(value: string | null): string {
  if (!value) return "/";
  // Only allow same-origin relative paths.
  if (!value.startsWith("/") || value.startsWith("//")) return "/";
  return value;
}

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { signIn, signUp, user, loading } = useSession();
  const next = safeNext(searchParams.get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);

  useEffect(() => {
    if (!loading && user) router.replace(next);
  }, [loading, user, next, router]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (mode === "signup") {
      if (displayName.trim().length === 0) {
        setError("Choose a display name.");
        return;
      }
      if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
        setError("Use at least 8 characters with a letter and a number.");
        return;
      }
      if (!acceptTerms) {
        setError("You must accept the Terms of Service to create an account.");
        return;
      }
    }
    setBusy(true);
    try {
      if (mode === "login") await signIn(email.trim(), password);
      else await signUp(email.trim(), password, displayName.trim(), acceptTerms);
      router.replace(next);
    } catch (cause) {
      const detail = (cause as { details?: { retryAfterSeconds?: number } }).details;
      const base = (cause as Error).message || (mode === "login" ? "Could not sign in" : "Could not create the account");
      if (detail?.retryAfterSeconds) {
        const minutes = Math.max(1, Math.ceil(detail.retryAfterSeconds / 60));
        setError(`${base} (about ${minutes} min)`);
      } else {
        setError(base);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ssa-auth">
      <div className="ssa-auth__card">
        <div className="ssa-auth__brand">
          <span className="ssa-logo-mark" aria-hidden="true">
            SSA
          </span>
          <div>
            <h1 className="ssa-auth__title">{mode === "login" ? "Welcome back" : "Create your free account"}</h1>
            <p className="ssa-auth__sub">
              {mode === "login" ? "Sign in to pick up where you left off." : "No ads. No paywall. No trackers. Ever."}
            </p>
          </div>
        </div>

        <form className="ssa-auth__form" onSubmit={submit} noValidate>
          {mode === "signup" ? (
            <div className="ssa-field">
              <label className="ssa-label" htmlFor="auth-name">
                Display name
              </label>
              <input
                id="auth-name"
                className="ssa-input"
                autoComplete="nickname"
                required
                maxLength={40}
                placeholder="What should we call you?"
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
              />
            </div>
          ) : null}

          <div className="ssa-field">
            <label className="ssa-label" htmlFor="auth-email">
              Email
            </label>
            <input
              id="auth-email"
              className="ssa-input"
              type="email"
              inputMode="email"
              autoComplete="email"
              required
              placeholder="you@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>

          <div className="ssa-field">
            <label className="ssa-label" htmlFor="auth-password">
              Password
            </label>
            <div className="ssa-inline" style={{ gap: 6, flexWrap: "nowrap" }}>
              <input
                id="auth-password"
                className="ssa-input"
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                required
                minLength={mode === "signup" ? 8 : undefined}
                maxLength={128}
                placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button
                type="button"
                className="ssa-btn ssa-btn--ghost ssa-btn--sm"
                aria-pressed={showPassword}
                onClick={() => setShowPassword((value) => !value)}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
          </div>

          {mode === "signup" ? (
            <label className="ssa-hint" htmlFor="auth-terms" style={{ display: "flex", gap: 8, alignItems: "flex-start", cursor: "pointer" }}>
              <input
                id="auth-terms"
                type="checkbox"
                required
                checked={acceptTerms}
                onChange={(event) => setAcceptTerms(event.target.checked)}
                style={{ marginTop: 3 }}
              />
              <span>
                I have read and agree to the{" "}
                <Link href="/terms" target="_blank" rel="noopener noreferrer" style={{ color: "var(--ssa-orange)", fontWeight: 700 }}>
                  Terms of Service
                </Link>{" "}
                and{" "}
                <Link href="/privacy" target="_blank" rel="noopener noreferrer" style={{ color: "var(--ssa-orange)", fontWeight: 700 }}>
                  Privacy Policy
                </Link>
                .
              </span>
            </label>
          ) : null}

          {error ? (
            <p className="ssa-error-text" role="alert">
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            className="ssa-btn ssa-btn--primary ssa-btn--lg"
            disabled={busy || !email || !password || (mode === "signup" && (!displayName.trim() || !acceptTerms))}
          >
            {busy ? (mode === "login" ? "Signing in…" : "Creating account…") : mode === "login" ? "Sign in" : "Create account"}
          </button>
        </form>

        {mode === "login" ? (
          <p className="ssa-auth__foot" style={{ marginTop: 4 }}>
            <Link href="/reset-password">Forgot your password?</Link>
          </p>
        ) : null}

        <p className="ssa-auth__foot">
          {mode === "login" ? (
            <>
              New to SSA?{" "}
              <Link href={`/signup${searchParams.get("next") ? `?next=${encodeURIComponent(next)}` : ""}`}>Create a free account</Link>
            </>
          ) : (
            <>
              Already have an account?{" "}
              <Link href={`/login${searchParams.get("next") ? `?next=${encodeURIComponent(next)}` : ""}`}>Sign in</Link>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
