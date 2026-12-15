-- #310: order tenders (the multi-part payment ledger).
--
-- Additive only: one new enum and one append-only ledger table. No existing
-- column changes, so every current order reads exactly as before and a
-- pre-migration order simply has no tender rows (its paid base stays the
-- refund logic's concern, unchanged).
--
-- The exact diff was hand-written in a session without a shell; it is the
-- output shape of:
--   npx prisma migrate diff --from-schema <HEAD schema> \
--     --to-schema prisma/schema.prisma --script
-- Re-run that command and compare before applying.
--
-- Rollback: restore the pre-migration dump. Dropping the table by hand would
-- lose every tender already recorded.

-- CreateEnum
CREATE TYPE "OrderTenderMethod" AS ENUM ('cash', 'card', 'credit', 'online');

-- CreateTable
CREATE TABLE "order_tenders" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "method" "OrderTenderMethod" NOT NULL,
    "amount" INTEGER NOT NULL,
    "paidAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "gatewayRef" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "actorId" UUID NOT NULL,
    "actorRole" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_tenders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "order_tenders_orderId_idempotencyKey_key" ON "order_tenders"("orderId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "order_tenders_orderId_paidAt_idx" ON "order_tenders"("orderId", "paidAt");

-- CreateIndex
CREATE INDEX "order_tenders_userId_paidAt_idx" ON "order_tenders"("userId", "paidAt" DESC);

-- AddForeignKey
ALTER TABLE "order_tenders" ADD CONSTRAINT "order_tenders_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
