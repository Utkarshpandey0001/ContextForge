import { embedDocuments } from "@rag/ai";
import { getConfig } from "@rag/config";
import { getDatabase } from "@rag/database";
import type { DocumentIngestionJob } from "@rag/queue";
import { chunkDocument, getParser, normalizeParsedDocument } from "@rag/rag";
import { getObject } from "@rag/storage";
import type { Job } from "bullmq";

interface DocumentVersionRow {
  document_id: string;
  document_version_id: string;
  workspace_id: string;
  mime_type: string;
  object_key: string;
  version: number;
  status: string;
  active_document_version_id: string | null;
}

function safeFailureMessage(error: unknown): string {
  if (!(error instanceof Error)) return "Unknown ingestion failure";
  return error.message
    .replace(/https?:\/\/\S+/gi, "[redacted-url]")
    .replace(/(key|token|secret|password)\s*[=:]\s*\S+/gi, "$1=[redacted]")
    .slice(0, 1_000);
}

export async function processIngestion(job: Job<DocumentIngestionJob>): Promise<void> {
  const config = getConfig();
  const sql = getDatabase();
  const { documentId, documentVersionId, workspaceId } = job.data;

  const rows = await sql<DocumentVersionRow[]>`
    SELECT d.id AS document_id, dv.id AS document_version_id, d.workspace_id,
           d.mime_type, dv.object_key, dv.version, d.status, d.active_document_version_id
    FROM documents d
    JOIN document_versions dv ON dv.document_id = d.id
    WHERE d.id = ${documentId}
      AND dv.id = ${documentVersionId}
      AND d.workspace_id = ${workspaceId}
      AND d.deleted_at IS NULL
      AND d.status NOT IN ('deleting', 'deleted')
  `;
  const document = rows[0];
  if (!document) throw new Error("Document version is unavailable for ingestion");

  if (
    document.active_document_version_id === documentVersionId
    && document.status === "indexed"
  ) return;

  await sql.begin(async (transaction) => {
    await transaction`
      UPDATE ingestion_jobs
      SET status = 'processing', attempt_count = ${job.attemptsMade + 1},
          error = NULL, started_at = COALESCE(started_at, now())
      WHERE document_version_id = ${documentVersionId}
    `;
    await transaction`
      UPDATE documents
      SET status = CASE WHEN active_document_version_id IS NULL THEN 'processing' ELSE status END,
          updated_at = now()
      WHERE id = ${documentId}
    `;
  });

  try {
    const source = await getObject(document.object_key);
    const parsed = normalizeParsedDocument(await getParser(document.mime_type).parse(source));
    const chunks = chunkDocument(
      parsed,
      { documentId, documentVersionId, workspaceId },
      {
        chunkSizeTokens: config.CHUNK_SIZE_TOKENS,
        overlapTokens: config.CHUNK_OVERLAP_TOKENS,
      },
    );
    if (chunks.length === 0) throw new Error("Document produced no indexable chunks");

    const embeddings = await embedDocuments(chunks.map((chunk) => chunk.content));
    if (embeddings.length !== chunks.length) throw new Error("Embedding count does not match chunk count");

    await sql.begin(async (transaction) => {
      const states = await transaction<{ status: string }[]>`
        SELECT status FROM documents WHERE id = ${documentId} FOR UPDATE
      `;
      if (!states[0] || states[0].status === "deleting" || states[0].status === "deleted") {
        throw new Error("Document was deleted while ingestion was running");
      }
      await transaction`DELETE FROM document_chunks WHERE document_version_id = ${documentVersionId}`;

      for (let index = 0; index < chunks.length; index += 1) {
        const chunk = chunks[index];
        const embedding = embeddings[index];
        if (!chunk || !embedding) throw new Error("Missing chunk or embedding during persistence");
        const vector = `[${embedding.join(",")}]`;
        await transaction`
          INSERT INTO document_chunks (
            document_id, document_version_id, workspace_id, chunk_index, content,
            page_number, section, metadata, embedding
          ) VALUES (
            ${documentId}, ${documentVersionId}, ${workspaceId}, ${chunk.chunkIndex},
            ${chunk.content}, ${chunk.pageNumber ?? null}, ${chunk.section ?? null},
            ${JSON.stringify(chunk.metadata)}::jsonb, ${vector}::vector
          )
        `;
      }

      await transaction`
        UPDATE documents
        SET active_document_version_id = ${documentVersionId}, current_version = ${document.version},
            status = 'indexed', updated_at = now()
        WHERE id = ${documentId} AND deleted_at IS NULL AND status NOT IN ('deleting', 'deleted')
      `;
      await transaction`
        UPDATE ingestion_jobs
        SET status = 'completed', completed_at = now(), error = NULL
        WHERE document_version_id = ${documentVersionId}
      `;
    });
  } catch (error) {
    const message = safeFailureMessage(error);
    await sql.begin(async (transaction) => {
      await transaction`
        UPDATE ingestion_jobs SET status = 'failed', error = ${message}
        WHERE document_version_id = ${documentVersionId}
      `;
      await transaction`
        UPDATE documents
        SET status = CASE WHEN active_document_version_id IS NULL THEN 'failed' ELSE status END,
            updated_at = now()
        WHERE id = ${documentId}
      `;
    });
    throw error;
  }
}
