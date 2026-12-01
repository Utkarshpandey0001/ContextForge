import { S3Client } from "bun";
import { getConfig } from "@rag/config";

let storageClient: S3Client | undefined;

function getStorageClient(): S3Client {
  if (!storageClient) {
    const config = getConfig();
    storageClient = new S3Client({
      accessKeyId: config.S3_ACCESS_KEY_ID,
      secretAccessKey: config.S3_SECRET_ACCESS_KEY,
      endpoint: config.S3_ENDPOINT,
      region: config.S3_REGION,
      bucket: config.S3_BUCKET,
    });
  }
  return storageClient;
}

export function safeObjectFilename(filename: string): string {
  const normalized = filename.normalize("NFKC").replaceAll("\\", "/");
  const basename = normalized.split("/").at(-1) ?? "document";
  const safe = basename.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return safe || "document";
}

export function createDocumentObjectKey(input: {
  workspaceId: string;
  documentId: string;
  version: number;
  filename: string;
}): string {
  return `workspaces/${input.workspaceId}/documents/${input.documentId}/v${input.version}/${safeObjectFilename(input.filename)}`;
}

export async function uploadObject(
  key: string,
  body: Blob | ArrayBuffer | Uint8Array,
  contentType: string,
): Promise<void> {
  await getStorageClient().write(key, body, { type: contentType, acl: "private" });
}

export async function getObject(key: string): Promise<ArrayBuffer> {
  return getStorageClient().file(key).arrayBuffer();
}

export async function deleteObject(key: string): Promise<void> {
  await getStorageClient().delete(key);
}

export async function objectExists(key: string): Promise<boolean> {
  return getStorageClient().exists(key);
}

export function createPresignedDownloadUrl(key: string, expiresInSeconds = 300): string {
  return getStorageClient().presign(key, {
    method: "GET",
    expiresIn: expiresInSeconds,
  });
}
