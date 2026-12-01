import { getConfig } from "@rag/config";
import { getGeminiClient } from "./client";

const EMBEDDING_BATCH_SIZE = 64;

function validateEmbedding(values: number[] | undefined, dimensions: number): number[] {
  if (!values || values.length !== dimensions || values.some((value) => !Number.isFinite(value))) {
    throw new Error(`Gemini returned an invalid embedding; expected ${dimensions} dimensions`);
  }
  return values;
}

async function embedBatch(texts: string[], taskType: string): Promise<number[][]> {
  const config = getConfig();
  const response = await getGeminiClient().models.embedContent({
    model: config.GEMINI_EMBEDDING_MODEL,
    contents: texts,
    config: {
      taskType,
      outputDimensionality: config.EMBEDDING_DIMENSIONS,
    },
  });
  const embeddings = response.embeddings ?? [];
  if (embeddings.length !== texts.length) {
    throw new Error(`Gemini returned ${embeddings.length} embeddings for ${texts.length} inputs`);
  }
  return embeddings.map((embedding) =>
    validateEmbedding(embedding.values, config.EMBEDDING_DIMENSIONS),
  );
}

export async function embedDocuments(texts: string[]): Promise<number[][]> {
  const embeddings: number[][] = [];
  for (let offset = 0; offset < texts.length; offset += EMBEDDING_BATCH_SIZE) {
    const batch = texts.slice(offset, offset + EMBEDDING_BATCH_SIZE);
    embeddings.push(...await embedBatch(batch, "RETRIEVAL_DOCUMENT"));
  }
  return embeddings;
}

export async function embedQuery(query: string): Promise<number[]> {
  const [embedding] = await embedBatch([query], "RETRIEVAL_QUERY");
  if (!embedding) throw new Error("Gemini returned no query embedding");
  return embedding;
}
