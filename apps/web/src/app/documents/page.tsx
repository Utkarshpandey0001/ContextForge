"use client";

import { useEffect, useState, type FormEvent } from "react";
import { apiFetch, type Workspace } from "../../lib/api";

interface DocumentSummary {
  id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  status: "uploaded" | "queued" | "processing" | "indexed" | "failed" | "deleting";
  current_version: number;
}

export default function DocumentsPage() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<{ workspaces: Workspace[] }>("/v1/workspaces")
      .then((result) => {
        setWorkspaces(result.workspaces);
        setWorkspaceId((current) => current || result.workspaces[0]?.id || "");
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Could not load workspaces"));
  }, []);

  useEffect(() => {
    if (!workspaceId) return;
    let active = true;
    const load = () => apiFetch<{ documents: DocumentSummary[] }>(
      `/v1/documents?workspaceId=${encodeURIComponent(workspaceId)}`,
    ).then((result) => {
      if (active) setDocuments(result.documents);
    }).catch((caught: unknown) => {
      if (active) setError(caught instanceof Error ? caught.message : "Could not load documents");
    });
    void load();
    const timer = window.setInterval(load, 3_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [workspaceId]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = form.elements.namedItem("file") as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || !workspaceId) return;
    setBusy(true);
    setError("");
    const data = new FormData();
    data.append("workspaceId", workspaceId);
    data.append("file", file);
    try {
      await apiFetch("/v1/documents", { method: "POST", body: data });
      form.reset();
      const result = await apiFetch<{ documents: DocumentSummary[] }>(
        `/v1/documents?workspaceId=${encodeURIComponent(workspaceId)}`,
      );
      setDocuments(result.documents);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  async function viewSource(document: DocumentSummary) {
    const sourceWindow = window.open("about:blank", "_blank");
    try {
      const result = await apiFetch<{ url: string }>(`/v1/documents/${document.id}/source`);
      if (sourceWindow) sourceWindow.location.href = result.url;
      else window.location.href = result.url;
    } catch (caught) {
      sourceWindow?.close();
      setError(caught instanceof Error ? caught.message : "Could not open source");
    }
  }

  async function remove(document: DocumentSummary) {
    if (!window.confirm(`Delete ${document.filename}? This also removes its search index.`)) return;
    setError("");
    try {
      await apiFetch(`/v1/documents/${document.id}`, { method: "DELETE" });
      setDocuments((current) => current.filter((item) => item.id !== document.id));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Delete failed");
    }
  }

  async function reindex(document: DocumentSummary) {
    setError("");
    try {
      await apiFetch(`/v1/documents/${document.id}/reindex`, { method: "POST" });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Reindex failed");
    }
  }

  return <main className="container stack">
    <div><h1>Documents</h1><p className="muted">Original files remain private while indexing runs in the background.</p></div>
    <section className="card stack">
      <label>Workspace<select value={workspaceId} onChange={(event) => setWorkspaceId(event.target.value)}>
        {workspaces.map((workspace) => <option value={workspace.id} key={workspace.id}>{workspace.name}</option>)}
      </select></label>
      <form className="row" onSubmit={upload}>
        <input className="grow" required name="file" type="file" accept=".pdf,.docx,.md,.markdown,.txt" />
        <button disabled={busy || !workspaceId}>{busy ? "Uploading…" : "Upload"}</button>
      </form>
      {error && <p className="error">{error}</p>}
    </section>
    <section className="card"><h2>Workspace documents</h2><div className="list">
      {documents.map((document) => <article className="list-item row" key={document.id}>
        <div className="grow">
          <strong>{document.filename}</strong>
          <div className="muted">{(document.size_bytes / 1024).toFixed(1)} KB · version {document.current_version}</div>
        </div>
        <span className="status">{document.status}</span>
        <button className="secondary" onClick={() => void viewSource(document)}>View source</button>
        <button className="secondary" disabled={document.status !== "indexed"} onClick={() => void reindex(document)}>Reindex</button>
        <button className="danger" onClick={() => void remove(document)}>Delete</button>
      </article>)}
      {documents.length === 0 && <p className="muted">No documents in this workspace.</p>}
    </div></section>
  </main>;
}
