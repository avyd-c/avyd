import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EmbeddingsClient } from './embeddings.client';
import {
  chunkKnowledgeDocument,
  distinctiveKnowledgeTokens,
  knowledgeContentHash,
  knowledgeTokens,
  type KnowledgeSourceDocument,
} from './knowledge-chunking';
import {
  findCapability,
  KNOWLEDGE_CAPABILITIES,
  type KnowledgeCapability,
} from './knowledge-catalog';
import { rankChunks } from './knowledge-retrieval';

/** One chunk the assistant may ground an answer on. */
export interface RetrievedKnowledge {
  chunkId: string;
  /** The citation source: a repo-relative document path (سند §۲). */
  sourcePath: string;
  heading: string;
  content: string;
  score: number;
  route?: string | null;
  planGate?: string | null;
}

export interface KnowledgeRetrieveOptions {
  lang?: string;
  audience?: string;
  feature?: string;
  limit?: number;
}

/** One capability with its distinctive-token score for a query. */
export interface RankedKnowledgeCapability {
  capability: KnowledgeCapability;
  score: number;
}

export interface KnowledgeIngestResult {
  documents: number;
  chunks: number;
  skipped: number;
}

/** Bound on chunks one retrieval scans: the corpus is help text, not a lake. */
const RETRIEVE_SCAN_LIMIT = 2_000;
/** Excerpt cap handed to the model per chunk. */
const CONTENT_EXCERPT_MAX = 1_000;

/**
 * The product knowledge base (سند §۲): updatable, retrievable, cited.
 *
 * Two stores that must never mix: this corpus holds ONLY public product
 * documentation and the capability catalog — never a tenant's business rows,
 * chats, complaint text or financial data (§۲/§۷). Tenant data answers come
 * from the domain tools; this service answers «چطور در آوید…؟» from documents
 * with a `sourcePath` the owner can open. Absence is a first-class answer:
 * {@link retrieve} returning `[]` is what lets the caller say «این مسیر را
 * نمی‌توانم تأیید کنم» instead of inventing one.
 */
@Injectable()
export class KnowledgeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly embeddings: EmbeddingsClient,
  ) {}

  // ------------------------------------------------------------------- ingest

  /**
   * Ingest documents idempotently: an unchanged content hash skips the work,
   * a changed document replaces its chunks in one transaction, so a reader
   * never sees half an old version.
   */
  async ingest(
    documents: readonly KnowledgeSourceDocument[],
  ): Promise<KnowledgeIngestResult> {
    let chunks = 0;
    let skipped = 0;
    for (const doc of documents) {
      const contentHash = knowledgeContentHash(doc.content);
      const existing = await this.prisma.knowledgeDocument.findUnique({
        where: { sourcePath: doc.sourcePath },
      });
      if (
        existing &&
        existing.contentHash === contentHash &&
        !existing.isDeleted
      ) {
        skipped++;
        continue;
      }
      const drafts = chunkKnowledgeDocument(doc);
      const vectors = await this.embeddings.embed(
        drafts.map((draft) => draft.content),
      );
      await this.prisma.$transaction(async (tx) => {
        const row = await tx.knowledgeDocument.upsert({
          where: { sourcePath: doc.sourcePath },
          create: {
            sourcePath: doc.sourcePath,
            sourceType: doc.sourceType?.trim() || 'doc',
            lang: doc.lang?.trim() || 'fa',
            contentHash,
            version: 1,
          },
          update: {
            sourceType: doc.sourceType?.trim() || 'doc',
            lang: doc.lang?.trim() || 'fa',
            contentHash,
            version: (existing?.version ?? 0) + 1,
            isDeleted: false,
          },
        });
        await tx.knowledgeChunk.deleteMany({
          where: { documentId: row.id },
        });
        if (drafts.length > 0) {
          await tx.knowledgeChunk.createMany({
            data: drafts.map((draft, index) => ({
              documentId: row.id,
              ord: draft.ord,
              heading: draft.heading,
              content: draft.content,
              contentNorm: draft.contentNorm,
              lang: draft.lang,
              embedding: vectors?.[index] ?? [],
            })),
          });
        }
      });
      chunks += drafts.length;
    }
    return { documents: documents.length - skipped, chunks, skipped };
  }

  /**
   * Ingest a whole tree and retire documents that vanished from it.
   *
   * A removed guide must stop grounding answers («محتوای منسوخ مبنای پاسخ
   * نماند», §۲): rows outside this batch are flagged deleted, never silently
   * kept answering.
   */
  async ingestAll(
    documents: readonly KnowledgeSourceDocument[],
  ): Promise<KnowledgeIngestResult> {
    const result = await this.ingest(documents);
    const paths = documents.map((doc) => doc.sourcePath);
    await this.prisma.knowledgeDocument.updateMany({
      where: {
        ...(paths.length ? { sourcePath: { notIn: paths } } : {}),
        isDeleted: false,
      },
      data: { isDeleted: true },
    });
    return result;
  }

  // ----------------------------------------------------------------- retrieve

  /**
   * The chunks that answer a product question, best first.
   *
   * Keyword ranking always runs; the vector ranking joins only when the
   * embeddings service answered for this query. An empty result is honest
   * abstention material, not an error.
   */
  async retrieve(
    query: string,
    options: KnowledgeRetrieveOptions = {},
  ): Promise<RetrievedKnowledge[]> {
    const limit = Math.min(Math.max(options.limit ?? 5, 1), 8);
    const lang = options.lang?.trim() || 'fa';
    const rows = await this.prisma.knowledgeChunk.findMany({
      where: {
        lang,
        document: { isDeleted: false },
      },
      include: { document: { select: { sourcePath: true } } },
      orderBy: [{ documentId: 'asc' }, { ord: 'asc' }],
      take: RETRIEVE_SCAN_LIMIT,
    });
    const candidates = rows.filter((row) => {
      if (
        options.audience &&
        row.audience.length > 0 &&
        !row.audience.includes(options.audience)
      ) {
        return false;
      }
      if (
        options.feature &&
        row.feature.length > 0 &&
        !row.feature.includes(options.feature)
      ) {
        return false;
      }
      return true;
    });
    if (candidates.length === 0) return [];
    const queryVectors = await this.embeddings.embed([query]);
    const ranked = rankChunks(
      candidates.map((row) => ({
        ...row,
        embedding: row.embedding ?? [],
      })),
      query,
      queryVectors?.[0] ?? null,
    );
    return ranked.slice(0, limit).map(({ chunk, score }) => {
      const row = candidates.find((candidate) => candidate.id === chunk.id);
      return {
        chunkId: chunk.id,
        sourcePath: row?.document.sourcePath ?? '',
        heading: chunk.heading,
        content:
          chunk.contentNorm.length > CONTENT_EXCERPT_MAX
            ? chunk.content.slice(0, CONTENT_EXCERPT_MAX)
            : (row?.content ?? chunk.contentNorm),
        score,
        route: row?.route ?? null,
        planGate: row?.planGate ?? null,
      };
    });
  }

  // ------------------------------------------------------------------ catalog

  /**
   * Every capability scored by distinctive-token overlap, best first.
   *
   * Only {@link distinctiveKnowledgeTokens} vote: Persian stopwords
   * («در»، «است»…) are in nearly every prerequisite, so counting them tied
   * unrelated capabilities and handed the win to catalog order. A
   * stopword-only or empty query therefore scores nothing and ranks nobody.
   */
  rankCatalog(query: string): RankedKnowledgeCapability[] {
    const terms = new Set(distinctiveKnowledgeTokens(query));
    if (terms.size === 0) return [];
    return KNOWLEDGE_CAPABILITIES.map((capability) => {
      const haystack = new Set(
        knowledgeTokens(
          `${capability.topic} ${capability.title} ${capability.summary} ${capability.prerequisites}`,
        ),
      );
      let score = 0;
      for (const term of terms) if (haystack.has(term)) score++;
      return { capability, score };
    })
      .filter((row) => row.score > 0)
      .sort((a, b) => b.score - a.score);
  }

  /**
   * The one capability a guide may name for this query, or `undefined`.
   *
   * An exact topic id wins outright. Otherwise the top distinctive-token
   * score must strictly beat the runner-up (and be at least 1): a tie such
   * as «صندوق» — orders-pos, cash-register-shift and employees all contain
   * it — resolves to nothing, so the caller abstains instead of presenting
   * catalog order as relevance. This is the only resolution the assistant's
   * help builders may use; never `searchCatalog(...)[0]`.
   */
  resolveCatalog(query: string): KnowledgeCapability | undefined {
    const exact = findCapability(query);
    if (exact) return exact;
    const ranked = this.rankCatalog(query);
    const top = ranked[0];
    if (!top || top.score < 1) return undefined;
    const runnerUp = ranked[1];
    if (runnerUp && runnerUp.score >= top.score) return undefined;
    return top.capability;
  }

  /**
   * Capabilities matching a topic or free words, best first.
   *
   * An exact topic id wins outright; otherwise the title/summary/prerequisite
   * distinctive words vote. This is the «آوید این قابلیت را دارد؟» lookup — published
   * state per platform, never this tenant's plan state. A stopword-only or
   * empty query matches nothing (`[]`), never the whole catalog.
   */
  searchCatalog(query: string): KnowledgeCapability[] {
    const exact = findCapability(query);
    if (exact) return [exact];
    return this.rankCatalog(query).map((row) => row.capability);
  }
}
