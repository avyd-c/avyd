-- #206: tenant dimension on the append-only audit log.
--
-- Additive only: one nullable column and one composite index. Existing rows
-- keep "ownerId" NULL (platform-admin and assistant events), so every current
-- read is unchanged, and the new enum label is only declared here, never used
-- inside this migration.
--
-- No foreign key on purpose: a deleted tenant must not take its audit history
-- with it (the same rule as "conversationId" in 20261210000000_audit_assistant).
--
-- Rollback: restore the pre-migration dump. Dropping the column by hand would
-- lose the tenant attribution of every row written since.

ALTER TYPE "AuditTarget" ADD VALUE IF NOT EXISTS 'employee';

ALTER TABLE "audit_logs" ADD COLUMN "ownerId" UUID;

CREATE INDEX "audit_logs_ownerId_createdAt_idx" ON "audit_logs"("ownerId", "createdAt" DESC);
