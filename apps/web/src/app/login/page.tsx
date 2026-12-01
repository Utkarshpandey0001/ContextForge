"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { apiFetch } from "../../lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const data = new FormData(event.currentTarget);
    try {
      await apiFetch("/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: data.get("email"), password: data.get("password") }),
      });
      router.push("/dashboard");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Login failed");
    } finally {
      setBusy(false);
    }
  }

  return <main className="narrow"><form className="card stack" onSubmit={submit}>
    <div><h1>Sign in</h1><p className="muted">Access your private workspaces.</p></div>
    <label>Email<input required type="email" name="email" autoComplete="email" /></label>
    <label>Password<input required minLength={12} type="password" name="password" autoComplete="current-password" /></label>
    {error && <p className="error">{error}</p>}
    <button disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    <p className="muted">New here? <Link href="/register">Create an account</Link></p>
  </form></main>;
}
