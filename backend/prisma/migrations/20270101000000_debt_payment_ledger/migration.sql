-- Customer/customer-debt redesign: the debt-payment ledger.
--
-- Additive only: one new append-only table. Existing CustomerDebt rows keep
-- their guarded paid/total untouched, and settlements recorded before this
-- ledger simply have no payment rows; rows written without a method or a
-- replay key store NULL in those columns.
--
-- [orderId, idempotencyKey] is unique: a retried settle can never pay twice,
-- and NULL keys (PostgreSQL NULLS DISTINCT) keep keyless settles unlimited.
--
-- This SQL follows the exact output shape of:
--   npx prisma migrate diff --from-schema <HEAD schema> \
--     --to-schema prisma/schema.prisma --script
-- It was hand-written in the neighbouring migrations' shape
-- (20261215010000_add_order_tenders, 20261212000000_customer_entity) and
-- then verified statement-for-statement against that diff command's output
-- (identical modulo statement order and comments). It has NOT been applied
-- to a live database yet; `prisma migrate deploy` applies it in the
-- container entrypoint.
--
-- Rollback: restore the pre-migration dump. Dropping the table by hand would
-- lose every payment already recorded.

-- CreateTable
CREATE TABLE "debt_payments" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "debtId" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "customerId" UUID,
    "amount" INTEGER NOT NULL,
    "method" TEXT,
    "idempotencyKey" TEXT,
    "actorId" UUID,
    "paidAfter" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "debt_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "debt_payments_orderId_idempotencyKey_key" ON "debt_payments"("orderId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "debt_payments_orderId_createdAt_idx" ON "debt_payments"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "debt_payments_userId_createdAt_idx" ON "debt_payments"("userId", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "debt_payments" ADD CONSTRAINT "debt_payments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debt_payments" ADD CONSTRAINT "debt_payments_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "customer_debts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debt_payments" ADD CONSTRAINT "debt_payments_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debt_payments" ADD CONSTRAINT "debt_payments_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
