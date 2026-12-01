import { RedisClient } from "bun";
import { getConfig } from "@rag/config";
import {
  Queue,
  Worker,
  createBunRedisClient,
  type BunRedisRawClient,
  type Processor,
} from "bullmq";

export const DOCUMENT_INGESTION_QUEUE = "document-ingestion";

export interface DocumentIngestionJob {
  documentId: string;
  documentVersionId: string;
  workspaceId: string;
}

function createRedisConnection() {
  const rawClient = new RedisClient(getConfig().REDIS_URL, {
    autoReconnect: true,
    enableOfflineQueue: true,
  });
  return createBunRedisClient(rawClient as unknown as BunRedisRawClient);
}

let ingestionQueue: Queue<DocumentIngestionJob> | undefined;

export function getIngestionQueue(): Queue<DocumentIngestionJob> {
  ingestionQueue ??= new Queue<DocumentIngestionJob>(DOCUMENT_INGESTION_QUEUE, {
    connection: createRedisConnection(),
    defaultJobOptions: {
      attempts: 4,
      backoff: { type: "exponential", delay: 2_000 },
      removeOnComplete: { age: 86_400, count: 1_000 },
      removeOnFail: { age: 604_800, count: 5_000 },
    },
  });
  return ingestionQueue;
}

export async function enqueueDocumentIngestion(data: DocumentIngestionJob): Promise<string> {
  const job = await getIngestionQueue().add("ingest", data, {
    jobId: data.documentVersionId,
  });
  if (!job.id) throw new Error("BullMQ did not assign a job ID");
  return job.id;
}

export function createIngestionWorker(
  processor: Processor<DocumentIngestionJob>,
): Worker<DocumentIngestionJob> {
  return new Worker<DocumentIngestionJob>(DOCUMENT_INGESTION_QUEUE, processor, {
    connection: createRedisConnection(),
    concurrency: 2,
  });
}

export async function closeIngestionQueue(): Promise<void> {
  await ingestionQueue?.close();
  ingestionQueue = undefined;
}
