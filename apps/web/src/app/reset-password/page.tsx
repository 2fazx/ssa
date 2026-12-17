"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { api } from "@/lib/client-api";

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const requestReset = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await api.requestPasswordReset(email.trim());
      setMessage("If an account exists for that email, a reset link is on its way. The link expires in 30 minutes.");
    } catch (cause) {
      setError((cause as Error).message || "Could not send the reset email");
    } finally {
      setBusy(false);
    }
  };

  const confirmReset = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (password.length < 8 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
      setError("Use at least 8 characters with a letter and a number.");
      return;
    }
    if (password !== confirm) {
      setError("The two passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      await api.resetPassword({ token, password });
      setMessage("Your password has been changed. You can sign in with the new password now.");
      setPassword("");
      setConfirm("");
    } catch (cause) {
      setError((cause as Error).message || "Could not reset the password");
    } finally {
      setBusy(false);
    }
  };

  if (token) {
    return (
      <div className="ssa-auth">
        <div className="ssa-auth__card">
          <div className="ssa-auth__brand">
            <span className="ssa-logo-mark" aria-hidden="true">SSA</span>
            <div>
              <h1 className="ssa-auth__title">Choose a new password</h1>
              <p className="ssa-auth__sub">Reset links are single-use and expire after 30 minutes.</p>
            </div>
          </div>
          <form className="ssa-auth__form" onSubmit={confirmReset} noValidate>
            <div className="ssa-field">
              <label className="ssa-label" htmlFor="reset-password">New password</label>
              <input
                id="reset-password"
                className="ssa-input"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                maxLength={128}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
            <div className="ssa-field">
              <label className="ssa-label" htmlFor="reset-confirm">Confirm password</label>
              <input
                id="reset-confirm"
                className="ssa-input"
                type="password"
                autoComplete="new-password"
                required
                minLength={8}
                maxLength={128}
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
              />
            </div>
            {error ? <p className="ssa-error-text" role="alert">{error}</p> : null}
            {message ? <p className="ssa-hint" role="status">{message}</p> : null}
            <button type="submit" className="ssa-btn ssa-btn--primary ssa-btn--lg" disabled={busy || !password || !confirm}>
              {busy ? "Updating…" : "Set new password"}
            </button>
          </form>
          <p className="ssa-auth__foot">
            <Link href="/login">Back to sign in</Link>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="ssa-auth">
      <div className="ssa-auth__card">
        <div className="ssa-auth__brand">
          <span className="ssa-logo-mark" aria-hidden="true">SSA</span>
          <div>
            <h1 className="ssa-auth__title">Reset your password</h1>
            <p className="ssa-auth__sub">We will email you a single-use link that expires in 30 minutes.</p>
          </div>
        </div>
        <form className="ssa-auth__form" onSubmit={requestReset} noValidate>
          <div className="ssa-field">
            <label className="ssa-label" htmlFor="reset-email">Email</label>
            <input
              id="reset-email"
              className="ssa-input"
              type="email"
              autoComplete="email"
              required
              placeholder="you@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>
          {error ? <p className="ssa-error-text" role="alert">{error}</p> : null}
          {message ? <p className="ssa-hint" role="status">{message}</p> : null}
          <button type="submit" className="ssa-btn ssa-btn--primary ssa-btn--lg" disabled={busy || !email}>
            {busy ? "Sending…" : "Send reset link"}
          </button>
        </form>
        <p className="ssa-auth__foot">
          <Link href="/login">Back to sign in</Link>
        </p>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="ssa-auth" aria-busy="true" />}>
      <ResetPasswordForm />
    </Suspense>
  );
}
