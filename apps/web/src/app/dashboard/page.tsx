"use client";

import { useEffect, useState } from "react";
import { apiFetch, type Workspace } from "../../lib/api";

export default function DashboardPage() {
  const [email, setEmail] = useState("");
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([
      apiFetch<{ user: { email: string } }>("/v1/auth/me"),
      apiFetch<{ workspaces: Workspace[] }>("/v1/workspaces"),
    ]).then(([me, result]) => {
      setEmail(me.user.email);
      setWorkspaces(result.workspaces);
    }).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Could not load dashboard"));
  }, []);

  return <main className="container stack">
    <div><h1>Dashboard</h1><p className="muted">{email || "Loading account…"}</p></div>
    {error && <p className="error">{error}</p>}
    <section className="card"><h2>Workspaces</h2><div className="list">
      {workspaces.map((workspace) => <div className="list-item" key={workspace.id}>
        <strong>{workspace.name}</strong> <span className="status">{workspace.role}</span>
      </div>)}
      {!error && workspaces.length === 0 && <p className="muted">Loading workspaces…</p>}
    </div></section>
  </main>;
}
