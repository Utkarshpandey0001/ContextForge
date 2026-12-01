import { getConfig } from "@rag/config";
import { getDatabase } from "@rag/database";
import { enqueueDocumentIngestion } from "@rag/queue";
import {
  createDocumentObjectKey,
  createPresignedDownloadUrl,
  deleteObject,
  uploadObject,
} from "@rag/storage";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { authenticate, requireWorkspaceMembership } from "../auth";
import { AppError } from "../errors";

const uuidSchema = z.string().uuid();
const listQuerySchema = z.object({ workspaceId: uuidSchema });
const documentParamsSchema = z.object({ id: uuidSchema });

const supportedMimeTypes = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/markdown",
  "text/plain",
]);

const mimeTypeByExtension: Record<string, string> = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".md": "text/markdown",
  ".markdown": "text/markdown",
  ".txt": "text/plain",
};

function resolveMimeType(filename: string, reportedMimeType: string): string | undefined {
  const lowerFilename = filename.toLowerCase();
  const extension = Object.keys(mimeTypeByExtension).find((candidate) => lowerFilename.endsWith(candidate));
  return extension ? mimeTypeByExtension[extension] : supportedMimeTypes.has(reportedMimeType) ? reportedMimeType : undefined;
}

function getMultipartField(fields: Record<string, unknown>, name: string): string | undefined {
  const field = fields[name];
  if (!field || typeof field !== "object" || !("value" in field)) return undefined;
  return typeof field.value === "string" ? field.value : undefined;
}

export async function registerDocumentRoutes(app: FastifyInstance): Promise<void> {
  app.post("/v1/documents", { preHandler: authenticate }, async (request, reply) => {
    const part = await request.file();
    if (!part) throw new AppError("FILE_REQUIRED", "A document file is required", 400);

    const fileBuffer = await part.toBuffer();
    const workspaceId = uuidSchema.parse(getMultipartField(part.fields, "workspaceId"));
    await requireWorkspaceMembership(request.user.sub, workspaceId);

    const mimeType = resolveMimeType(part.filename, part.mimetype);
    if (!mimeType) {
      throw new AppError(
        "UNSUPPORTED_DOCUMENT_TYPE",
        "Only PDF, DOCX, Markdown, and TXT files are supported",
        415,
      );
    }

    const config = getConfig();
    if (fileBuffer.byteLength > config.MAX_UPLOAD_SIZE_MB * 1024 * 1024) {
      throw new AppError("FILE_TOO_LARGE", `File exceeds the ${config.MAX_UPLOAD_SIZE_MB} MB limit`, 413);
    }

    const documentId = crypto.randomUUID();
    const documentVersionId = crypto.randomUUID();
    const objectKey = createDocumentObjectKey({
      workspaceId,
      documentId,
      version: 1,
      filename: part.filename,
    });
    const contentHash = new Bun.CryptoHasher("sha256").update(fileBuffer).digest("hex");

    await uploadObject(objectKey, fileBuffer, mimeType);

    const sql = getDatabase();
    let ingestionJobId: string;
    try {
      ingestionJobId = await sql.begin(async (transaction) => {
        await transaction`
          INSERT INTO documents (
            id, workspace_id, uploaded_by, filename, mime_type, size_bytes,
            object_key, content_hash, status, current_version
          ) VALUES (
            ${documentId}, ${workspaceId}, ${request.user.sub}, ${part.filename},
            ${mimeType}, ${fileBuffer.byteLength}, ${objectKey}, ${contentHash}, 'uploaded', 1
          )
        `;
        await transaction`
          INSERT INTO document_versions (
            id, document_id, version, object_key, parser_version, chunker_version, embedding_model
          ) VALUES (
            ${documentVersionId}, ${documentId}, 1, ${objectKey}, '1', '1',
            ${config.GEMINI_EMBEDDING_MODEL}
          )
        `;
        const jobs = await transaction<{ id: string }[]>`
          INSERT INTO ingestion_jobs (document_id, document_version_id, status)
          VALUES (${documentId}, ${documentVersionId}, 'queued')
          RETURNING id
        `;
        const job = jobs[0];
        if (!job) throw new Error("Ingestion job insert returned no row");
        return job.id;
      });
    } catch (error) {
      await deleteObject(objectKey).catch(() => undefined);
      throw error;
    }

    try {
      const bullmqJobId = await enqueueDocumentIngestion({ documentId, documentVersionId, workspaceId });
      await sql.begin(async (transaction) => {
        await transaction`
          UPDATE ingestion_jobs SET bullmq_job_id = ${bullmqJobId} WHERE id = ${ingestionJobId}
        `;
        await transaction`
          UPDATE documents SET status = 'queued', updated_at = now() WHERE id = ${documentId}
        `;
      });
    } catch {
      await sql.begin(async (transaction) => {
        await transaction`
          UPDATE ingestion_jobs SET status = 'failed', error = 'Failed to enqueue ingestion job'
          WHERE id = ${ingestionJobId}
        `;
        await transaction`
          UPDATE documents SET status = 'failed', updated_at = now() WHERE id = ${documentId}
        `;
      });
      throw new AppError(
        "INGESTION_QUEUE_UNAVAILABLE",
        "Document was stored but could not be queued",
        503,
      );
    }

    return reply.status(202).send({ documentId, status: "queued" });
  });

  app.get("/v1/documents", { preHandler: authenticate }, async (request) => {
    const { workspaceId } = listQuerySchema.parse(request.query);
    await requireWorkspaceMembership(request.user.sub, workspaceId);
    const sql = getDatabase();
    const documents = await sql`
      SELECT id, filename, mime_type, size_bytes::integer AS size_bytes, status,
             current_version, created_at, updated_at
      FROM documents
      WHERE workspace_id = ${workspaceId} AND deleted_at IS NULL
      ORDER BY created_at DESC
    `;
    return { documents };
  });

  app.get("/v1/documents/:id", { preHandler: authenticate }, async (request) => {
    const { id } = documentParamsSchema.parse(request.params);
    const sql = getDatabase();
    const documents = await sql`
      SELECT d.id, d.workspace_id, d.filename, d.mime_type,
             d.size_bytes::integer AS size_bytes, d.status, d.current_version,
             d.created_at, d.updated_at
      FROM documents d
      JOIN workspace_members wm ON wm.workspace_id = d.workspace_id
      WHERE d.id = ${id} AND wm.user_id = ${request.user.sub} AND d.deleted_at IS NULL
    `;
    const document = documents[0];
    if (!document) throw new AppError("DOCUMENT_NOT_FOUND", "Document not found", 404);
    return { document };
  });

  app.get("/v1/documents/:id/status", { preHandler: authenticate }, async (request) => {
    const { id } = documentParamsSchema.parse(request.params);
    const sql = getDatabase();
    const rows = await sql`
      SELECT d.id, d.status, ij.error, ij.attempt_count, ij.started_at, ij.completed_at
      FROM documents d
      JOIN workspace_members wm ON wm.workspace_id = d.workspace_id
      LEFT JOIN LATERAL (
        SELECT error, attempt_count, started_at, completed_at
        FROM ingestion_jobs WHERE document_id = d.id ORDER BY created_at DESC LIMIT 1
      ) ij ON true
      WHERE d.id = ${id} AND wm.user_id = ${request.user.sub} AND d.deleted_at IS NULL
    `;
    const status = rows[0];
    if (!status) throw new AppError("DOCUMENT_NOT_FOUND", "Document not found", 404);
    return { document: status };
  });

  app.get("/v1/documents/:id/source", { preHandler: authenticate }, async (request) => {
    const { id } = documentParamsSchema.parse(request.params);
    const sql = getDatabase();
    const rows = await sql<{ object_key: string }[]>`
      SELECT d.object_key
      FROM documents d
      JOIN workspace_members wm ON wm.workspace_id = d.workspace_id
      WHERE d.id = ${id}
        AND wm.user_id = ${request.user.sub}
        AND d.deleted_at IS NULL
        AND d.status NOT IN ('deleting', 'deleted')
    `;
    const document = rows[0];
    if (!document) throw new AppError("DOCUMENT_NOT_FOUND", "Document not found", 404);
    return {
      url: createPresignedDownloadUrl(document.object_key, 300),
      expiresInSeconds: 300,
    };
  });

  app.delete("/v1/documents/:id", { preHandler: authenticate }, async (request, reply) => {
    const { id } = documentParamsSchema.parse(request.params);
    const sql = getDatabase();
    const document = await sql.begin(async (transaction) => {
      const rows = await transaction<{ object_key: string; status: string }[]>`
        SELECT d.object_key, d.status
        FROM documents d
        JOIN workspace_members wm ON wm.workspace_id = d.workspace_id
        WHERE d.id = ${id} AND wm.user_id = ${request.user.sub}
        FOR UPDATE OF d
      `;
      const existing = rows[0];
      if (!existing) throw new AppError("DOCUMENT_NOT_FOUND", "Document not found", 404);
      if (existing.status === "deleted") return existing;

      await transaction`
        UPDATE documents
        SET status = 'deleting', active_document_version_id = NULL, updated_at = now()
        WHERE id = ${id}
      `;
      await transaction`DELETE FROM document_chunks WHERE document_id = ${id}`;
      return existing;
    });

    if (document.status !== "deleted") {
      await deleteObject(document.object_key);
      await sql.begin(async (transaction) => {
        await transaction`DELETE FROM document_versions WHERE document_id = ${id}`;
        await transaction`
          UPDATE documents
          SET status = 'deleted', deleted_at = COALESCE(deleted_at, now()), updated_at = now()
          WHERE id = ${id}
        `;
      });
    }

    return reply.status(204).send();
  });

  app.post("/v1/documents/:id/reindex", { preHandler: authenticate }, async (request, reply) => {
    const { id } = documentParamsSchema.parse(request.params);
    const config = getConfig();
    const sql = getDatabase();
    const documentVersionId = crypto.randomUUID();

    const pending = await sql.begin(async (transaction) => {
      const documents = await transaction<{
        workspace_id: string;
        object_key: string;
      }[]>`
        SELECT d.workspace_id, d.object_key
        FROM documents d
        JOIN workspace_members wm ON wm.workspace_id = d.workspace_id
        WHERE d.id = ${id}
          AND wm.user_id = ${request.user.sub}
          AND d.deleted_at IS NULL
          AND d.status NOT IN ('deleting', 'deleted')
        FOR UPDATE OF d
      `;
      const document = documents[0];
      if (!document) throw new AppError("DOCUMENT_NOT_FOUND", "Document not found", 404);
      const versions = await transaction<{ next_version: number }[]>`
        SELECT COALESCE(MAX(version), 0)::integer + 1 AS next_version
        FROM document_versions WHERE document_id = ${id}
      `;
      const nextVersion = versions[0]?.next_version;
      if (!nextVersion) throw new Error("Could not allocate the next document version");

      await transaction`
        INSERT INTO document_versions (
          id, document_id, version, object_key, parser_version, chunker_version, embedding_model
        ) VALUES (
          ${documentVersionId}, ${id}, ${nextVersion}, ${document.object_key},
          '1', '1', ${config.GEMINI_EMBEDDING_MODEL}
        )
      `;
      const jobs = await transaction<{ id: string }[]>`
        INSERT INTO ingestion_jobs (document_id, document_version_id, status)
        VALUES (${id}, ${documentVersionId}, 'queued')
        RETURNING id
      `;
      const ingestionJob = jobs[0];
      if (!ingestionJob) throw new Error("Ingestion job insert returned no row");
      return { ...document, nextVersion, ingestionJobId: ingestionJob.id };
    });

    try {
      const bullmqJobId = await enqueueDocumentIngestion({
        documentId: id,
        documentVersionId,
        workspaceId: pending.workspace_id,
      });
      await sql`
        UPDATE ingestion_jobs SET bullmq_job_id = ${bullmqJobId} WHERE id = ${pending.ingestionJobId}
      `;
    } catch {
      await sql`DELETE FROM document_versions WHERE id = ${documentVersionId}`;
      throw new AppError("INGESTION_QUEUE_UNAVAILABLE", "Reindexing could not be queued", 503);
    }

    return reply.status(202).send({
      documentId: id,
      documentVersionId,
      version: pending.nextVersion,
      status: "queued",
    });
  });
}
