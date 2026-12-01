import { z } from "zod";

const positiveInteger = z.coerce.number().int().positive();

const environmentSchema = z
  .object({
    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url(),
    GEMINI_API_KEY: z.string().min(1),
    GEMINI_MODEL: z.string().min(1).default("gemini-2.5-flash"),
    GEMINI_EMBEDDING_MODEL: z.string().min(1).default("gemini-embedding-001"),
    EMBEDDING_DIMENSIONS: positiveInteger.max(2_000).default(768),
    S3_ENDPOINT: z.string().url(),
    S3_REGION: z.string().min(1).default("auto"),
    S3_BUCKET: z.string().min(1),
    S3_ACCESS_KEY_ID: z.string().min(1),
    S3_SECRET_ACCESS_KEY: z.string().min(1),
    CHUNK_SIZE_TOKENS: positiveInteger.default(700),
    CHUNK_OVERLAP_TOKENS: z.coerce.number().int().nonnegative().default(100),
    DENSE_TOP_K: positiveInteger.default(30),
    LEXICAL_TOP_K: positiveInteger.default(30),
    RRF_K: positiveInteger.default(60),
    FINAL_CONTEXT_K: positiveInteger.default(8),
    JWT_SECRET: z.string().min(32),
    MAX_UPLOAD_SIZE_MB: positiveInteger.default(25),
    API_PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
    WEB_URL: z.string().url().default("http://localhost:3000"),
  })
  .superRefine((environment, context) => {
    if (environment.CHUNK_OVERLAP_TOKENS >= environment.CHUNK_SIZE_TOKENS) {
      context.addIssue({
        code: "custom",
        message: "CHUNK_OVERLAP_TOKENS must be less than CHUNK_SIZE_TOKENS",
        path: ["CHUNK_OVERLAP_TOKENS"],
      });
    }
  });

export type AppConfig = z.infer<typeof environmentSchema>;

let cachedConfig: AppConfig | undefined;

export function getConfig(environment: Record<string, string | undefined> = process.env): AppConfig {
  cachedConfig ??= environmentSchema.parse(environment);
  return cachedConfig;
}

export function parseConfig(environment: Record<string, string | undefined>): AppConfig {
  return environmentSchema.parse(environment);
}
