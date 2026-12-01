import { estimateTokenCount } from "../chunking";
import type { Citation, RetrievalCandidate } from "./types";

export interface BuiltContext {
  text: string;
  citations: Citation[];
  chunks: RetrievalCandidate[];
}

export function buildContext(
  candidates: RetrievalCandidate[],
  options: { maxChunks: number; maxTokens: number },
): BuiltContext {
  const selected: RetrievalCandidate[] = [];
  const seenChunkIds = new Set<string>();
  const seenContent = new Set<string>();
  let tokenCount = 0;

  for (const candidate of candidates) {
    if (selected.length >= options.maxChunks) break;
    const contentKey = candidate.content.trim();
    if (seenChunkIds.has(candidate.chunkId) || seenContent.has(contentKey)) continue;
    const candidateTokens = estimateTokenCount(candidate.content);
    if (selected.length > 0 && tokenCount + candidateTokens > options.maxTokens) continue;
    selected.push(candidate);
    seenChunkIds.add(candidate.chunkId);
    seenContent.add(contentKey);
    tokenCount += candidateTokens;
  }

  const text = selected.map((candidate) => [
    `[SOURCE ${candidate.chunkId}]`,
    `Document: ${candidate.filename}`,
    candidate.pageNumber ? `Page: ${candidate.pageNumber}` : undefined,
    candidate.section ? `Section: ${candidate.section}` : undefined,
    "",
    candidate.content,
  ].filter((line) => line !== undefined).join("\n")).join("\n\n---\n\n");

  return {
    text,
    chunks: selected,
    citations: selected.map((candidate) => ({
      chunkId: candidate.chunkId,
      documentId: candidate.documentId,
      filename: candidate.filename,
      page: candidate.pageNumber,
      section: candidate.section,
    })),
  };
}
