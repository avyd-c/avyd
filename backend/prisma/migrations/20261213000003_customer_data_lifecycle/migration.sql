-- #229: customer data lifecycle (retention windows, export, erasure).
--
-- Additive only: one enum, one tenant-owned table and one audit target label.
-- A missing policy row means "keep forever", so no existing tenant changes
-- behaviour until an owner saves a retention window.
--
-- Generated offline with:
--   npx prisma migrate diff --from-schema <HEAD schema> \
--     --to-schema prisma/schema.prisma --script
--
-- Rollback: restore the pre-migration dump. Dropping the table by hand would
-- lose every tenant's configured retention window.

-- CreateEnum
CREATE TYPE "RetentionCategory" AS ENUM ('assistant_conversations', 'order_pii');

-- AlterEnum
ALTER TYPE "AuditTarget" ADD VALUE IF NOT EXISTS 'customer';

-- CreateTable
CREATE TABLE "retention_policies" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "category" "RetentionCategory" NOT NULL,
    "retentionDays" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "retention_policies_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "retention_policies_category_retentionDays_idx" ON "retention_policies"("category", "retentionDays");

-- CreateIndex
CREATE UNIQUE INDEX "retention_policies_userId_category_key" ON "retention_policies"("userId", "category");

-- AddForeignKey
ALTER TABLE "retention_policies" ADD CONSTRAINT "retention_policies_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
