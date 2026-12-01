import type { ParsedDocument, ParsedSection } from "./types";

export interface ChunkingOptions {
  chunkSizeTokens: number;
  overlapTokens: number;
}

export interface ChunkIdentity {
  documentId: string;
  documentVersionId: string;
  workspaceId: string;
}

export interface DocumentChunk extends ChunkIdentity {
  chunkIndex: number;
  content: string;
  pageNumber?: number;
  section?: string;
  metadata: Record<string, string | number | boolean>;
  estimatedTokens: number;
}

export function estimateTokenCount(text: string): number {
  const tokens = text.match(/[\p{L}\p{N}_]+|[^\s]/gu) ?? [];
  return tokens.reduce((count, token) => {
    if (/^[\p{L}\p{N}_]+$/u.test(token)) return count + Math.max(1, Math.ceil(token.length / 4));
    return count + 1;
  }, 0);
}

function splitLongUnit(text: string, maximumTokens: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const parts: string[] = [];
  let current: string[] = [];
  let count = 0;

  for (const word of words) {
    const wordTokens = estimateTokenCount(word);
    if (current.length > 0 && count + wordTokens > maximumTokens) {
      parts.push(current.join(" "));
      current = [];
      count = 0;
    }
    current.push(word);
    count += wordTokens;
  }
  if (current.length > 0) parts.push(current.join(" "));
  return parts;
}

function splitIntoUnits(text: string, maximumTokens: number): string[] {
  const paragraphs = text.split(/\n{2,}/).map((value) => value.trim()).filter(Boolean);
  const units: string[] = [];

  for (const paragraph of paragraphs) {
    if (estimateTokenCount(paragraph) <= maximumTokens) {
      units.push(paragraph);
      continue;
    }

    const sentences = paragraph.split(/(?<=[.!?])\s+(?=[\p{Lu}\p{N}])/u);
    for (const sentence of sentences) {
      if (estimateTokenCount(sentence) <= maximumTokens) units.push(sentence);
      else units.push(...splitLongUnit(sentence, maximumTokens));
    }
  }
  return units;
}

function overlapTail(units: string[], overlapTokens: number): string[] {
  if (overlapTokens === 0) return [];
  const tail: string[] = [];
  let tokenCount = 0;
  for (let index = units.length - 1; index >= 0; index -= 1) {
    const unit = units[index];
    if (!unit) continue;
    const tokens = estimateTokenCount(unit);
    if (tail.length > 0 && tokenCount + tokens > overlapTokens) break;
    tail.unshift(unit);
    tokenCount += tokens;
  }
  return tail;
}

function chunkSection(section: ParsedSection, options: ChunkingOptions): string[] {
  const units = splitIntoUnits(section.text, options.chunkSizeTokens);
  const chunks: string[] = [];
  let current: string[] = [];
  let currentTokens = 0;

  for (const unit of units) {
    const unitTokens = estimateTokenCount(unit);
    if (current.length > 0 && currentTokens + unitTokens > options.chunkSizeTokens) {
      chunks.push(current.join("\n\n"));
      current = overlapTail(current, options.overlapTokens);
      currentTokens = estimateTokenCount(current.join("\n\n"));
      while (current.length > 0 && currentTokens + unitTokens > options.chunkSizeTokens) {
        current.shift();
        currentTokens = estimateTokenCount(current.join("\n\n"));
      }
    }
    current.push(unit);
    currentTokens += unitTokens;
  }
  if (current.length > 0) chunks.push(current.join("\n\n"));
  return chunks;
}

export function chunkDocument(
  document: ParsedDocument,
  identity: ChunkIdentity,
  options: ChunkingOptions,
): DocumentChunk[] {
  if (options.chunkSizeTokens <= 0) throw new Error("chunkSizeTokens must be positive");
  if (options.overlapTokens < 0 || options.overlapTokens >= options.chunkSizeTokens) {
    throw new Error("overlapTokens must be non-negative and less than chunkSizeTokens");
  }

  const chunks: DocumentChunk[] = [];
  for (const parsedSection of document.sections) {
    for (const content of chunkSection(parsedSection, options)) {
      chunks.push({
        ...identity,
        chunkIndex: chunks.length,
        content,
        ...(parsedSection.pageNumber ? { pageNumber: parsedSection.pageNumber } : {}),
        ...(parsedSection.section ? { section: parsedSection.section } : {}),
        metadata: { ...document.metadata, ...parsedSection.metadata },
        estimatedTokens: estimateTokenCount(content),
      });
    }
  }
  return chunks;
}
