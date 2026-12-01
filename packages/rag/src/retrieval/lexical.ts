import { getDatabase } from "@rag/database";
import type { RetrievalCandidate } from "./types";

interface LexicalRow {
  chunk_id: string;
  document_id: string;
  content: string;
  filename: string;
  page_number: number | null;
  section: string | null;
  metadata: Record<string, unknown>;
  score: number;
}

export async function lexicalSearch(input: {
  workspaceId: string;
  query: string;
  topK: number;
}): Promise<RetrievalCandidate[]> {
  const sql = getDatabase();
  const rows = await sql<LexicalRow[]>`
    SELECT dc.id AS chunk_id, dc.document_id, dc.content, d.filename,
           dc.page_number, dc.section, dc.metadata,
           ts_rank_cd(dc.search_vector, websearch_to_tsquery('english', ${input.query})) AS score
    FROM document_chunks dc
    JOIN documents d ON d.id = dc.document_id
    WHERE dc.workspace_id = ${input.workspaceId}
      AND d.workspace_id = ${input.workspaceId}
      AND d.deleted_at IS NULL
      AND d.status NOT IN ('deleting', 'deleted')
      AND dc.document_version_id = d.active_document_version_id
      AND dc.search_vector @@ websearch_to_tsquery('english', ${input.query})
    ORDER BY score DESC, dc.id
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
    lexicalScore: row.score,
  }));
}
