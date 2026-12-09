-- W0-04: every assistant write is traceable.
-- Additive only. The new AuditTarget values are appended, never used inside
-- this migration, so enum changes and column changes can be deployed together.
-- Rollback: restore the pre-migration dump. Reversing by hand would have to
-- drop the index and columns and recreate the enum without the new labels;
-- a dump restore is the supported path.

ALTER TYPE "AuditTarget" ADD VALUE IF NOT EXISTS 'menu';
ALTER TYPE "AuditTarget" ADD VALUE IF NOT EXISTS 'category';
ALTER TYPE "AuditTarget" ADD VALUE IF NOT EXISTS 'item';
ALTER TYPE "AuditTarget" ADD VALUE IF NOT EXISTS 'inventory';
ALTER TYPE "AuditTarget" ADD VALUE IF NOT EXISTS 'order';
ALTER TYPE "AuditTarget" ADD VALUE IF NOT EXISTS 'assistant';

ALTER TABLE "audit_logs"
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN "requestId" TEXT,
  ADD COLUMN "conversationId" TEXT;

CREATE INDEX "audit_logs_conversationId_idx" ON "audit_logs"("conversationId");
