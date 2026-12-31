-- Assistant grounding persistence + product knowledge base (سند §۲/§۵/§۷).
-- Additive only: new nullable/defaulted columns and two new tables, so the
-- migration is safe to apply before any code reads the new columns and the
-- rollback is dropping them (or restoring the pre-deploy dump).

ALTER TABLE "assistant_conversation_turns" ADD COLUMN "clarification" JSONB;
ALTER TABLE "assistant_conversation_turns" ADD COLUMN "evidence" JSONB;
ALTER TABLE "assistant_conversation_turns" ADD COLUMN "grounding" JSONB;
ALTER TABLE "assistant_conversation_turns" ADD COLUMN "truncated" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "assistant_conversation_turns" ADD COLUMN "pendingIntent" JSONB;
ALTER TABLE "assistant_conversation_turns" ADD COLUMN "requestId" TEXT NOT NULL DEFAULT '';
ALTER TABLE "assistant_conversation_turns" ADD COLUMN "modelName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "assistant_conversation_turns" ADD COLUMN "toolName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "assistant_conversation_turns" ADD COLUMN "promptTokens" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "assistant_conversation_turns" ADD COLUMN "completionTokens" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "assistant_conversation_turns" ADD COLUMN "latencyMs" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "knowledge_documents" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "sourcePath" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL DEFAULT 'doc',
    "lang" TEXT NOT NULL DEFAULT 'fa',
    "contentHash" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "commitSha" TEXT NOT NULL DEFAULT '',
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "knowledge_documents_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "knowledge_chunks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "documentId" UUID NOT NULL,
    "ord" INTEGER NOT NULL DEFAULT 0,
    "heading" TEXT NOT NULL DEFAULT '',
    "content" TEXT NOT NULL,
    "contentNorm" TEXT NOT NULL,
    "lang" TEXT NOT NULL DEFAULT 'fa',
    "audience" TEXT[],
    "feature" TEXT[],
    "route" TEXT,
    "planGate" TEXT,
    "embedding" DOUBLE PRECISION[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "knowledge_chunks_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "knowledge_documents_sourcePath_key" ON "knowledge_documents"("sourcePath");
CREATE UNIQUE INDEX "knowledge_documents_contentHash_key" ON "knowledge_documents"("contentHash");
CREATE UNIQUE INDEX "knowledge_chunks_documentId_ord_key" ON "knowledge_chunks"("documentId", "ord");
CREATE INDEX "knowledge_chunks_documentId_idx" ON "knowledge_chunks"("documentId");
CREATE INDEX "knowledge_chunks_lang_idx" ON "knowledge_chunks"("lang");

ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "knowledge_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;
