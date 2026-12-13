-- #198: order refunds.
--
-- Additive only: one counter on orders (default 0, so every existing order
-- reads exactly as before) and one append-only ledger table. The guarded
-- UPDATE of orders.refundedTotal and the ledger row are written in one
-- transaction, so the counter can never disagree with the rows.
--
-- The exact diff was hand-written in a session without a shell; it is the
-- output shape of:
--   npx prisma migrate diff --from-schema <HEAD schema> \
--     --to-schema prisma/schema.prisma --script
-- Re-run that command and compare before applying.
--
-- Rollback: restore the pre-migration dump. Dropping the table by hand would
-- lose every refund already recorded.

-- AlterTable
ALTER TABLE "orders" ADD COLUMN "refundedTotal" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "order_refunds" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "amount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "actorId" UUID NOT NULL,
    "actorRole" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "refundedAfter" INTEGER NOT NULL,
    "stockReversed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "order_refunds_orderId_idempotencyKey_key" ON "order_refunds"("orderId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "order_refunds_orderId_createdAt_idx" ON "order_refunds"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "order_refunds_userId_createdAt_idx" ON "order_refunds"("userId", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "order_refunds" ADD CONSTRAINT "order_refunds_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
