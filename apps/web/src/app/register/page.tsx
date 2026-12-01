"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { apiFetch } from "../../lib/api";

export default function RegisterPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const data = new FormData(event.currentTarget);
    try {
      await apiFetch("/v1/auth/register", {
        method: "POST",
        body: JSON.stringify({ email: data.get("email"), password: data.get("password") }),
      });
      router.push("/dashboard");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Registration failed");
    } finally {
      setBusy(false);
    }
  }

  return <main className="narrow"><form className="card stack" onSubmit={submit}>
    <div><h1>Create account</h1><p className="muted">A private workspace is created automatically.</p></div>
    <label>Email<input required type="email" name="email" autoComplete="email" /></label>
    <label>Password<input required minLength={12} maxLength={128} type="password" name="password" autoComplete="new-password" /></label>
    {error && <p className="error">{error}</p>}
    <button disabled={busy}>{busy ? "Creating…" : "Create account"}</button>
    <p className="muted">Already registered? <Link href="/login">Sign in</Link></p>
  </form></main>;
}
