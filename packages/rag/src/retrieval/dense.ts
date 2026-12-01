import { getDatabase } from "@rag/database";
import type { RetrievalCandidate } from "./types";

interface DenseRow {
  chunk_id: string;
  document_id: string;
  content: string;
  filename: string;
  page_number: number | null;
  section: string | null;
  metadata: Record<string, unknown>;
  score: number;
}

export async function denseSearch(input: {
  workspaceId: string;
  queryEmbedding: number[];
  topK: number;
}): Promise<RetrievalCandidate[]> {
  if (input.queryEmbedding.some((value) => !Number.isFinite(value))) {
    throw new Error("Query embedding contains a non-finite value");
  }
  const vector = `[${input.queryEmbedding.join(",")}]`;
  const sql = getDatabase();
  const rows = await sql<DenseRow[]>`
    SELECT dc.id AS chunk_id, dc.document_id, dc.content, d.filename,
           dc.page_number, dc.section, dc.metadata,
           1 - (dc.embedding <=> ${vector}::vector) AS score
    FROM document_chunks dc
    JOIN documents d ON d.id = dc.document_id
    WHERE dc.workspace_id = ${input.workspaceId}
      AND d.workspace_id = ${input.workspaceId}
      AND d.deleted_at IS NULL
      AND d.status NOT IN ('deleting', 'deleted')
      AND dc.document_version_id = d.active_document_version_id
    ORDER BY dc.embedding <=> ${vector}::vector
    LIMIT ${input.topK}
  `;
  return rows.map((row) => ({
    chunkId: row.chunk_id,
    documentId: row.document_id,
    content: row.content,
    filename: row.filename,
    pageNumber: row.page_number,
    section: row.section,
    metadata: row.metadata,
    denseScore: row.score,
  }));
}
