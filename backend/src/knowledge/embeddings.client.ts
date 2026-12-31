import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Client for the local embeddings service (docs/10-assistant D2).
 *
 * Fail-open by design: an unset `EMBEDDINGS_BASE_URL`, a down service, a
 * timeout or a dimension mismatch all read as "no vectors" (`null`) and the
 * retrieval degrades to keyword-only. The assistant must never fail to answer
 * because an optional ranking service is missing, and the backend must boot
 * without it — so nothing here throws and nothing connects at module init.
 */
@Injectable()
export class EmbeddingsClient {
  private readonly logger = new Logger(EmbeddingsClient.name);

  constructor(private readonly config: ConfigService) {}

  private read(key: string): string {
    return this.config.get<string>(key)?.trim() ?? '';
  }

  /** Configured base URL, or '' when embeddings are off. */
  baseUrl(): string {
    return this.read('EMBEDDINGS_BASE_URL').replace(/\/+$/, '');
  }

  private expectedDim(): number {
    const raw = Number(this.read('EMBEDDINGS_DIM'));
    return Number.isInteger(raw) && raw > 0 ? raw : 1024;
  }

  private timeoutMs(): number {
    const raw = Number(this.read('EMBEDDINGS_TIMEOUT_MS'));
    return Number.isFinite(raw) && raw > 0 ? raw : 10_000;
  }

  /**
   * Embed a batch of texts, or `null` when embeddings are unavailable.
   *
   * The text-embeddings-inference service accepts `{ inputs }` and answers
   * with one vector per input; a single string input also works there, but the
   * batch form keeps one code path for ingest and query alike. A response
   * whose shape or dimension disagrees with the configured model is treated
   * as unavailable — ranking on vectors from another model would be noise
   * dressed as signal.
   */
  async embed(texts: readonly string[]): Promise<number[][] | null> {
    const base = this.baseUrl();
    if (!base || texts.length === 0) return null;
    try {
      const response = await fetch(`${base}/embed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inputs: [...texts] }),
        signal: AbortSignal.timeout(this.timeoutMs()),
      });
      if (!response.ok) return null;
      const payload: unknown = await response.json();
      const vectors = this.asVectors(payload, texts.length);
      return vectors;
    } catch (err) {
      // Machine code only: a URL or body fragment must never reach the log.
      const raw = (err as { code?: unknown })?.code ?? (err as Error)?.name;
      const code = typeof raw === 'string' && raw !== '' ? raw : 'unknown';
      this.logger.warn(`Embeddings request failed: ${code.slice(0, 32)}`);
      return null;
    }
  }

  private asVectors(payload: unknown, expected: number): number[][] | null {
    // TEI answers a bare array of vectors for a batch; a lone string input
    // also accepts a single bare vector. Accept both, reject everything else.
    const rows: unknown[] = Array.isArray(payload)
      ? (payload as unknown[])
      : [];
    const isVector = (row: unknown): row is number[] =>
      Array.isArray(row) &&
      row.length === this.expectedDim() &&
      row.every((value) => typeof value === 'number' && Number.isFinite(value));
    if (rows.length === 1 && expected === 1 && isVector(rows[0])) {
      return [rows[0]];
    }
    if (rows.length === expected && rows.every(isVector)) {
      return rows;
    }
    // One bare vector for one input (`{ inputs: "…" }` services).
    if (expected === 1 && isVector(payload)) return [payload];
    return null;
  }
}
