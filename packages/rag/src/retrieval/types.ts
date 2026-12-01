export interface RetrievalCandidate {
  chunkId: string;
  documentId: string;
  content: string;
  filename: string;
  pageNumber: number | null;
  section: string | null;
  metadata: Record<string, unknown>;
  denseScore?: number;
  lexicalScore?: number;
  rrfScore?: number;
}

export interface Citation {
  chunkId: string;
  documentId: string;
  filename: string;
  page: number | null;
  section: string | null;
}

export interface Reranker {
  rerank(query: string, candidates: RetrievalCandidate[]): Promise<RetrievalCandidate[]>;
}
