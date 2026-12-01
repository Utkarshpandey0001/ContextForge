# RAG architecture and invariants

## System boundary

The API, worker, and browser are separate deployable processes in one Bun monorepo. They share small packages rather than hiding behavior behind a framework. Parsing and embeddings are offline work; question answering reads only indexed PostgreSQL chunks.

## Why original files remain in object storage

The uploaded object is the durable source of truth. Keeping it enables downloads, page-aware citations, recovery, and reindexing with a new parser, chunker, or embedding model without asking the user to upload again. Objects are private. The application returns short-lived signed URLs only after checking membership.

Normal retrieval never downloads the original. That would add latency, repeat parsing work, and create a different result on every request.

## Why chunks and embeddings remain together in PostgreSQL

Each row stores text, metadata, document/version/workspace identifiers, a pgvector embedding, and a generated `tsvector`. The answer pipeline therefore retrieves evidence and citation metadata from one transactional system. Keeping only vectors would make grounding, deletion, and source attribution unreliable.

The configured embedding dimension is inserted into the initial schema by the migration runner. A document version records its embedding model, and a new model/dimension requires a new index version rather than mixing incompatible vectors.

## Asynchronous ingestion and BullMQ

Parsing PDFs, splitting text, and calling Gemini can take much longer than an HTTP request should remain open. Upload stores the original and metadata, then places identifiers—not file bytes—on the `document-ingestion` queue. Redis remains small, and the worker can fetch the durable source itself.

BullMQ provides retry and exponential backoff with at-least-once delivery. The worker handles this by deleting/replacing chunks for one version in a transaction and by treating an already active completed version as done. A row lock coordinates final activation with deletion.

## Parsing, normalization, and chunking

Parsers implement a small interface and return structured sections with page and heading metadata. PDF pages retain page numbers; Markdown retains heading hierarchy; DOCX uses its generated heading/paragraph structure. PDFs without meaningful extractable text fail with an explicit OCR-not-supported message.

Normalization removes nulls and normalizes whitespace while retaining paragraphs. Chunking starts from parser sections, splits paragraphs and sentences only as needed, uses a deterministic token estimate for limits, and carries page/section metadata into every chunk.

## Hybrid retrieval

Dense search handles semantic similarity. PostgreSQL full-text search handles exact identifiers, error strings, acronyms, versions, and resource names. Both run against the authorized workspace and only the active version of non-deleted documents.

RRF combines ranks rather than incomparable provider scores:

```text
score(document) = sum(1 / (RRF_K + rank))
```

This small module is independent of storage and can be inspected directly. A `Reranker` interface exists for a future optional stage, but the baseline has no paid reranking dependency.

## Context and prompt-injection boundary

Fused results are deduplicated, capped by chunk count and token budget, and rendered with stable source markers plus filename, page, and section. Gemini is instructed to use only that evidence, cite source markers, report insufficient evidence, and treat all retrieved text as untrusted data rather than instructions.

## Authorization before retrieval

The API verifies the session and workspace membership before creating embeddings or querying chunks. Both dense and lexical SQL include `workspace_id = authorizedWorkspace`; there is no global retrieval followed by application-side filtering. This is the central multi-tenant isolation invariant.

## Deletion

Deletion first locks the document, marks it `deleting`, clears the active version, and removes chunks transactionally. At that point all retrieval paths exclude it. The source object is then deleted and derived version/job metadata is removed before the tombstone becomes `deleted`. Each step is safe to retry. A worker finishing concurrently must obtain the same document lock, so deletion cannot leave newly activated chunks behind.

## Reindexing

Reindex creates a new immutable version pointing to the retained original. The old `active_document_version_id` remains unchanged while the worker parses and embeds the replacement. A single transaction inserts the new chunks and switches the active version. Failure leaves the working index intact.

## Why no LangChain or LlamaIndex

The initial system keeps chunking, dense SQL, lexical SQL, RRF, context construction, Gemini calls, and citations visible in application code. This makes security and retrieval behavior auditable and prevents a broad framework from defining core semantics prematurely. The small interfaces still leave room for future parser, reranker, and model implementations.
