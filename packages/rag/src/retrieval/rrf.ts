import type { RetrievalCandidate } from "./types";

export function reciprocalRankFusion(
  rankings: RetrievalCandidate[][],
  rrfK: number,
): RetrievalCandidate[] {
  if (rrfK <= 0) throw new Error("rrfK must be positive");
  const fused = new Map<string, RetrievalCandidate>();

  for (const ranking of rankings) {
    ranking.forEach((candidate, index) => {
      const contribution = 1 / (rrfK + index + 1);
      const existing = fused.get(candidate.chunkId);
      fused.set(candidate.chunkId, {
        ...(existing ?? candidate),
        ...candidate,
        rrfScore: (existing?.rrfScore ?? 0) + contribution,
        ...(existing?.denseScore !== undefined ? { denseScore: existing.denseScore } : {}),
        ...(existing?.lexicalScore !== undefined ? { lexicalScore: existing.lexicalScore } : {}),
      });
    });
  }

  return [...fused.values()].sort((left, right) =>
    (right.rrfScore ?? 0) - (left.rrfScore ?? 0) || left.chunkId.localeCompare(right.chunkId)
  );
}
