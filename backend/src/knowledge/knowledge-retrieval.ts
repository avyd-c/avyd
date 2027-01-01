import {
  distinctiveKnowledgeTokens,
  knowledgeTokens,
} from './knowledge-chunking';

/**
 * Ranking for the product knowledge base (سند §۲).
 *
 * Two rankings exist and neither is allowed to pretend to be the other:
 * keyword scoring over the normalized chunk (always available, Persian-aware)
 * and cosine similarity over stored embeddings (only when the embeddings
 * service answered at ingest AND at query time). When both exist they fuse by
 * reciprocal rank — the standard honest merge — and a chunk that only one
 * ranking saw can still surface. Absence of the embeddings service degrades
 * to keyword-only, exactly the fail-open rule of docs/10-assistant D2.
 */

export interface RankableChunk {
  id: string;
  heading: string;
  contentNorm: string;
  embedding?: readonly number[] | null;
}

const HEADING_BOOST = 6;
const MAX_TERM_COUNT = 5;
const RRF_K = 60;

/** Term-frequency keyword score of one chunk for one query. */
export function keywordScore(query: string, chunk: RankableChunk): number {
  // Distinctive tokens only (shared stopword list): a function-word-only
  // query must score zero, never match every chunk that contains «در».
  const terms = [...new Set(distinctiveKnowledgeTokens(query))];
  if (terms.length === 0) return 0;
  const headingTokens = new Set(knowledgeTokens(chunk.heading));
  const bodyTokens = knowledgeTokens(chunk.contentNorm);
  const counts = new Map<string, number>();
  for (const token of bodyTokens) {
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  let score = 0;
  for (const term of terms) {
    const inBody = Math.min(counts.get(term) ?? 0, MAX_TERM_COUNT);
    score += inBody;
    if (headingTokens.has(term)) score += HEADING_BOOST;
  }
  return score;
}

/** Cosine similarity, or 0 for missing/mismatched vectors (never NaN). */
export function cosineSimilarity(
  a: readonly number[],
  b: readonly number[],
): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/** One ranked chunk with the fused score the caller sorts by. */
export interface RankedChunk<Chunk extends RankableChunk> {
  chunk: Chunk;
  score: number;
  keywordScore: number;
  vectorScore: number;
}

/**
 * Fuse the keyword and (optional) vector rankings of a candidate set.
 *
 * Candidates are the already-filtered chunks (lang/audience/feature applied by
 * the service). A chunk scoring 0 on the only ranking that ran is dropped:
 * retrieval must be able to say "nothing found", which is the abstention the
 * grounding layer turns into «مسیر را نمی‌توانم تأیید کنم» (سند §۲).
 */
export function rankChunks<Chunk extends RankableChunk>(
  chunks: readonly Chunk[],
  query: string,
  queryEmbedding?: readonly number[] | null,
): RankedChunk<Chunk>[] {
  const keyword = new Map<string, number>();
  const vector = new Map<string, number>();
  for (const chunk of chunks) {
    const kw = keywordScore(query, chunk);
    if (kw > 0) keyword.set(chunk.id, kw);
    if (queryEmbedding && chunk.embedding?.length) {
      const cos = cosineSimilarity(queryEmbedding, chunk.embedding);
      if (cos > 0) vector.set(chunk.id, cos);
    }
  }
  if (keyword.size === 0 && vector.size === 0) return [];

  const byKeyword = [...keyword.entries()].sort((a, b) => b[1] - a[1]);
  const byVector = [...vector.entries()].sort((a, b) => b[1] - a[1]);
  const keywordRank = new Map(byKeyword.map(([id], i) => [id, i + 1]));
  const vectorRank = new Map(byVector.map(([id], i) => [id, i + 1]));
  const byId = new Map(chunks.map((chunk) => [chunk.id, chunk]));

  const fused: RankedChunk<Chunk>[] = [];
  for (const id of new Set([...keyword.keys(), ...vector.keys()])) {
    const chunk = byId.get(id);
    if (!chunk) continue;
    const score =
      (keywordRank.has(id) ? 1 / (RRF_K + keywordRank.get(id)!) : 0) +
      (vectorRank.has(id) ? 1 / (RRF_K + vectorRank.get(id)!) : 0);
    fused.push({
      chunk,
      score,
      keywordScore: keyword.get(id) ?? 0,
      vectorScore: vector.get(id) ?? 0,
    });
  }
  return fused.sort((a, b) => b.score - a.score);
}
