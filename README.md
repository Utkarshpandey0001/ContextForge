# Production RAG Core

A multi-user retrieval-augmented generation application built as a Bun workspace. Original documents are stored privately in Neon Object Storage, ingestion runs asynchronously through BullMQ, chunks and embeddings live in Neon PostgreSQL with pgvector, and answers combine dense and lexical retrieval with Reciprocal Rank Fusion (RRF).

## Architecture

```mermaid
flowchart LR
  subgraph Offline ingestion
    U[Authenticated upload] --> S3[Neon Object Storage]
    U --> DB[(Neon PostgreSQL)]
    U --> Q[BullMQ / Redis]
    Q --> W[Bun worker]
    W --> S3
    W --> P[Parse and normalize]
    P --> C[Structure-aware chunking]
    C --> E[Gemini document embeddings]
    E --> DB
  end

  subgraph Online retrieval
    A[Authorized question] --> QE[Gemini query embedding]
    QE --> D[Workspace-filtered pgvector search]
    A --> L[Workspace-filtered full-text search]
    D --> R[RRF]
    L --> R
    R --> X[Bounded cited context]
    X --> G[Gemini streaming generation]
    G --> UI[Next.js answer and citations]
  end
```

The monorepo contains:

- `apps/web`: Next.js and React client.
- `apps/api`: Fastify API running on Bun.
- `apps/worker`: BullMQ ingestion worker.
- `packages/config`: validated environment configuration.
- `packages/database`: reusable Bun SQL connection and migration runner.
- `packages/storage`: Bun-native private S3 client.
- `packages/queue`: BullMQ queue using its Bun Redis adapter.
- `packages/rag`: parsers, normalization, chunking, retrieval, RRF, and context construction.
- `packages/ai`: Gemini embeddings and grounded generation.

See [docs/architecture.md](docs/architecture.md) for the design rationale and invariants.

## Technology

- Bun runtime and package manager
- Next.js, React, and strict TypeScript
- Fastify
- Neon PostgreSQL, pgvector, and PostgreSQL full-text search
- Neon Object Storage through Bun's native `S3Client`
- BullMQ and Redis through BullMQ's Bun adapter
- Google Gemini through `@google/genai`

No OpenAI APIs, LangChain, LlamaIndex, managed file search, or external vector database are used.

## Local setup

Prerequisites are Bun 1.3 or newer, a Neon PostgreSQL database with permission to enable pgvector, a private Neon Object Storage bucket, Gemini credentials, and Redis.

```bash
cp .env.example .env
bun install
docker compose up redis -d
bun run db:migrate
```

Fill `.env` with real credentials before migration or startup. `.env` and environment-specific variants are ignored by Git. Never place secrets in `.env.example`.

Run each process in a separate terminal:

```bash
bun run dev:api
bun run dev:worker
bun run dev:web
```

The defaults are web on `http://localhost:3000`, API on `http://localhost:3001`, and Redis on `redis://localhost:6379`.

## Configuration

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Pooled Neon PostgreSQL URL with SSL |
| `REDIS_URL` | BullMQ Redis connection |
| `GEMINI_API_KEY` | Gemini API credential |
| `GEMINI_MODEL` | Streaming generation model |
| `GEMINI_EMBEDDING_MODEL` | Embedding model, normally `gemini-embedding-001` |
| `EMBEDDING_DIMENSIONS` | Embedding and pgvector dimension, maximum 2000 for the HNSW index |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET` | Neon Object Storage target |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Private object storage credentials |
| `CHUNK_SIZE_TOKENS`, `CHUNK_OVERLAP_TOKENS` | Chunking limits |
| `DENSE_TOP_K`, `LEXICAL_TOP_K` | Candidate counts per retriever |
| `RRF_K`, `FINAL_CONTEXT_K` | Fusion constant and final context count |
| `JWT_SECRET` | At least 32 characters; signs one-hour HttpOnly sessions |
| `MAX_UPLOAD_SIZE_MB` | Multipart file limit |
| `API_PORT`, `WEB_URL` | API binding and allowed browser origin |
| `NEXT_PUBLIC_API_URL` | Browser-visible API base URL |

`EMBEDDING_DIMENSIONS` is substituted into the first migration by the Bun migration runner. Changing it after the schema has been applied requires a deliberate re-embedding/schema migration; existing vectors from incompatible models or dimensions must not be mixed.

## Database migrations

Run migrations only through the workspace script so the configured vector dimension is applied:

```bash
bun run db:migrate
```

Applied filenames are recorded in `schema_migrations`. Migrations enable pgvector, add the relational model and constraints, create a GIN full-text index, and create an HNSW cosine index.

## Ingestion

`POST /v1/documents` authenticates the user, checks workspace membership, validates the file, hashes it, uploads the original object, writes document/version/job records, and enqueues only identifiers. It returns `202` without parsing or embedding.

The worker downloads the original, selects the PDF/DOCX/Markdown/TXT parser, normalizes without destroying structure, chunks under configured token estimates, batches Gemini `RETRIEVAL_DOCUMENT` embeddings, and transactionally replaces chunks for that version. Activation happens only after every chunk is stored, so retries do not duplicate chunks and a failed reindex never replaces a working index. Scanned PDFs fail clearly because OCR is intentionally out of scope.

## Retrieval and chat

`POST /v1/chat/stream` performs membership authorization before any retrieval. Both SQL queries include the authorized `workspace_id` and require the active document version:

1. Gemini produces a `RETRIEVAL_QUERY` embedding.
2. pgvector cosine search returns dense candidates.
3. PostgreSQL `websearch_to_tsquery` returns lexical candidates.
4. The application computes RRF directly.
5. Duplicate chunks are removed and context is bounded.
6. Gemini streams an evidence-only answer over SSE.
7. Citation events include chunk, document, filename, page, and section metadata.

Citation clicks request a newly authorized, five-minute presigned source URL. PDFs use `#page=N` when a page is available.

## Deletion and reindexing

Deletion locks and marks the document `deleting`, clears its active version, and deletes chunks in the same database transaction. It then deletes the private source object and retains a minimal tombstone. Retrying is safe. Once deletion begins, neither dense nor lexical retrieval can return the document.

Reindexing reuses the original private object. It creates a new version and background job while the old active version remains queryable. The worker atomically activates the new version only after successful parsing, embedding, and persistence.

## Security model

- Passwords use Bun's Argon2id implementation.
- JWTs expire after one hour and are stored in HttpOnly, SameSite cookies; production cookies are Secure.
- CORS is restricted to `WEB_URL` and credentials are explicitly enabled.
- Workspace membership is checked before retrieval, source access, reindexing, or deletion.
- Dense and lexical SQL include workspace filters; results are never globally retrieved and filtered afterward.
- SQL values are parameterized. Stack traces and secrets are not returned to clients.
- Source objects are private and normal RAG queries never fetch them.
- Retrieved text is explicitly treated as untrusted data, not model instructions.

## Verification

Local static verification:

```bash
bun run typecheck
bun run lint
bun run build
```

With all credentials present, migrate the database, start API and worker, then manually verify register → login → upload → queued response → worker indexing → hybrid chat → citations → source URL → deletion. Confirm directly that the source object exists before deletion, chunks use the active version, and both the object and chunks are absent afterward.

## Known limitations

- OCR, OAuth, reranking providers, and conversation persistence are not included.
- Chunk token counts use a deterministic local estimate rather than a model tokenizer.
- Status updates use polling, not WebSockets.
- Redis is the only optional local container; Postgres and object storage are managed Neon services.
- This phase intentionally omits Kubernetes, CI/CD, dedicated observability, and a large automated test suite.

Future improvements can add OCR, a reranker behind the existing interface, richer parsing, audit logs, rate limiting, conversation persistence, and operational telemetry without replacing the core retrieval pipeline.
