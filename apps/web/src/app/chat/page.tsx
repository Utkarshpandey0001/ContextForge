"use client";

import { useEffect, useState, type FormEvent } from "react";
import { API_URL, apiFetch, type Workspace } from "../../lib/api";

interface Citation {
  chunkId: string;
  documentId: string;
  filename: string;
  page: number | null;
  section: string | null;
}

interface StreamEvent {
  event: string;
  data: unknown;
}

function parseEvent(block: string): StreamEvent | undefined {
  let event = "message";
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
  }
  if (data.length === 0) return undefined;
  return { event, data: JSON.parse(data.join("\n")) as unknown };
}

export default function ChatPage() {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [workspaceId, setWorkspaceId] = useState("");
  const [question, setQuestion] = useState("");
  const [submittedQuestion, setSubmittedQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [citations, setCitations] = useState<Citation[]>([]);
  const [error, setError] = useState("");
  const [streaming, setStreaming] = useState(false);

  useEffect(() => {
    apiFetch<{ workspaces: Workspace[] }>("/v1/workspaces")
      .then((result) => {
        setWorkspaces(result.workspaces);
        setWorkspaceId(result.workspaces[0]?.id ?? "");
      })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Could not load workspaces"));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = question.trim();
    if (!message || !workspaceId) return;
    setStreaming(true);
    setError("");
    setAnswer("");
    setCitations([]);
    setSubmittedQuestion(message);

    try {
      const response = await fetch(`${API_URL}/v1/chat/stream`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId, message }),
      });
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => ({})) as { error?: { message?: string } };
        throw new Error(body.error?.message ?? "Chat request failed");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        buffer += decoder.decode(value, { stream: !done }).replaceAll("\r\n", "\n");
        let boundary = buffer.indexOf("\n\n");
        while (boundary >= 0) {
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const parsed = parseEvent(block);
          if (parsed?.event === "delta") {
            const data = parsed.data as { text?: string };
            if (data.text) setAnswer((current) => current + data.text);
          } else if (parsed?.event === "citations") {
            setCitations(parsed.data as Citation[]);
          } else if (parsed?.event === "error") {
            const data = parsed.data as { message?: string };
            throw new Error(data.message ?? "Answer stream failed");
          }
          boundary = buffer.indexOf("\n\n");
        }
        if (done) break;
      }
      setQuestion("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Chat failed");
    } finally {
      setStreaming(false);
    }
  }

  async function openCitation(citation: Citation) {
    const sourceWindow = window.open("about:blank", "_blank");
    try {
      const source = await apiFetch<{ url: string }>(`/v1/documents/${citation.documentId}/source`);
      const target = citation.page ? `${source.url}#page=${citation.page}` : source.url;
      if (sourceWindow) sourceWindow.location.href = target;
      else window.location.href = target;
    } catch (caught) {
      sourceWindow?.close();
      setError(caught instanceof Error ? caught.message : "Could not open citation");
    }
  }

  return <main className="container stack">
    <div><h1>Grounded chat</h1><p className="muted">Answers use only documents indexed in the selected workspace.</p></div>
    <section className="card stack">
      <label>Workspace<select value={workspaceId} onChange={(event) => setWorkspaceId(event.target.value)}>
        {workspaces.map((workspace) => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
      </select></label>
      <form className="stack" onSubmit={submit}>
        <label>Question<textarea value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask about your indexed documents…" /></label>
        <button disabled={streaming || !workspaceId || !question.trim()}>{streaming ? "Answering…" : "Ask"}</button>
      </form>
      {error && <p className="error">{error}</p>}
    </section>
    {(submittedQuestion || streaming) && <section className="card stack">
      <div><strong>Question</strong><p>{submittedQuestion}</p></div>
      <div><strong>Answer</strong><div className="answer">{answer || (streaming ? "Retrieving evidence…" : "No answer returned.")}</div></div>
      {citations.length > 0 && <div><strong>Sources</strong><div className="citations">
        {citations.map((citation) => <button className="citation" key={citation.chunkId} onClick={() => void openCitation(citation)}>
          {citation.filename}{citation.page ? ` · p. ${citation.page}` : ""}{citation.section ? ` · ${citation.section}` : ""}
        </button>)}
      </div></div>}
    </section>}
  </main>;
}
