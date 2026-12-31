import { Module } from '@nestjs/common';
import { EmbeddingsClient } from './embeddings.client';
import { KnowledgeService } from './knowledge.service';

/**
 * The product knowledge base (سند §۲).
 *
 * `PrismaModule` is global, so the service injects `PrismaService` directly;
 * `ConfigModule` is global too, for the embeddings client. The embeddings
 * service itself is optional infrastructure: with `EMBEDDINGS_BASE_URL` unset
 * retrieval is keyword-only and this module still works (docs/10-assistant D2).
 */
@Module({
  providers: [KnowledgeService, EmbeddingsClient],
  exports: [KnowledgeService, EmbeddingsClient],
})
export class KnowledgeModule {}
