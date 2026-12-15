-- #311: online order payment intents (Zarinpal authority -> one tender).
--
-- Additive only: one new enum and one new table. No existing column changes,
-- so every current order, tender and refund reads exactly as before and a
-- pre-migration order simply has no payment intents.
--
-- The exact diff was hand-written in a session without a shell; it is the
-- output shape of:
--   npx prisma migrate diff --from-schema <HEAD schema> \
--     --to-schema prisma/schema.prisma --script
-- Re-run that command and compare before applying.
--
-- Rollback: restore the pre-migration dump. Dropping the table by hand would
-- lose the authority each in-flight payment is identified by.

-- CreateEnum
CREATE TYPE "OrderPaymentIntentStatus" AS ENUM ('pending', 'verified', 'failed');

-- CreateTable
CREATE TABLE "order_payment_intents" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "authority" TEXT,
    "amount" INTEGER NOT NULL,
    "status" "OrderPaymentIntentStatus" NOT NULL DEFAULT 'pending',
    "refId" TEXT,
    "tenderId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "order_payment_intents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "order_payment_intents_authority_key" ON "order_payment_intents"("authority");

-- CreateIndex
CREATE UNIQUE INDEX "order_payment_intents_tenderId_key" ON "order_payment_intents"("tenderId");

-- CreateIndex
CREATE INDEX "order_payment_intents_orderId_createdAt_idx" ON "order_payment_intents"("orderId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "order_payment_intents_userId_createdAt_idx" ON "order_payment_intents"("userId", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "order_payment_intents" ADD CONSTRAINT "order_payment_intents_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_payment_intents" ADD CONSTRAINT "order_payment_intents_tenderId_fkey" FOREIGN KEY ("tenderId") REFERENCES "order_tenders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
