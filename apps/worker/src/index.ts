import { closeDatabase } from "@rag/database";
import { createIngestionWorker } from "@rag/queue";
import { processIngestion } from "./ingestion";

const worker = createIngestionWorker(processIngestion);

worker.on("completed", (job) => {
  console.info(`Completed ingestion job ${job.id}`);
});

worker.on("failed", (job) => {
  console.error(`Failed ingestion job ${job?.id ?? "unknown"}`);
});

async function shutdown(): Promise<void> {
  await worker.close();
  await closeDatabase();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
