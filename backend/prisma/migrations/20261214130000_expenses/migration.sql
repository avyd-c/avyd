-- #271: tenant-scoped expense ledger.
--
-- Additive only: one new table and one new AuditTarget label. `userId`
-- cascades with the business (the tenant root convention); the optional
-- receipt pointer is set to NULL when its media row is deleted, so an expense
-- is never lost with its attachment. The new enum label is only declared here,
-- never used inside this migration.
--
-- The exact diff was hand-written in a session without a shell; it is the
-- output shape of:
--   npx prisma migrate diff --from-schema <HEAD schema> \
--     --to-schema prisma/schema.prisma --script
-- Re-run that command and compare before applying.
--
-- Rollback: restore the pre-migration dump. Dropping the table by hand would
-- lose every recorded expense.

-- AlterEnum
ALTER TYPE "AuditTarget" ADD VALUE IF NOT EXISTS 'expense';

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "date" TIMESTAMPTZ(3) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "receiptMediaId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "expenses_userId_date_idx" ON "expenses"("userId", "date" DESC);

-- CreateIndex
CREATE INDEX "expenses_userId_category_date_idx" ON "expenses"("userId", "category", "date" DESC);

-- CreateIndex
CREATE INDEX "expenses_receiptMediaId_idx" ON "expenses"("receiptMediaId");

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_receiptMediaId_fkey" FOREIGN KEY ("receiptMediaId") REFERENCES "media"("id") ON DELETE SET NULL ON UPDATE CASCADE;
