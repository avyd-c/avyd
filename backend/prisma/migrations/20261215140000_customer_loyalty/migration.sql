-- #322: customer loyalty programme.
--
-- Additive only: four settings columns on the business row, one on/off flag on
-- the plan catalogue, and one append-only ledger table. No existing column
-- changes, so every current read is unchanged and a tenant that never enables
-- the programme keeps earning nothing.
--
-- The plan seeder is INSERT-ONLY, so the paid plans are switched on here as
-- well: a fresh install seeds them with loyalty already true, while an
-- existing database would otherwise keep plus/pro at the column default
-- (false) forever.
--
-- The exact diff was hand-written in a session without a shell; it is the
-- output shape of:
--   npx prisma migrate diff --from-schema <HEAD schema> \
--     --to-schema prisma/schema.prisma --script
-- Re-run that command and compare before applying.
--
-- Rollback: restore the pre-migration dump. Dropping the ledger by hand would
-- lose every points row already earned.

-- CreateEnum
CREATE TYPE "PointsReason" AS ENUM ('earn', 'redeem', 'expire', 'adjust');

-- AlterTable
ALTER TABLE "users" ADD COLUMN "loyaltyEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN "loyaltyEarnRate" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "users" ADD COLUMN "loyaltyRedemptionValue" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "users" ADD COLUMN "loyaltyExpiryDays" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "subscription_plans" ADD COLUMN "loyalty" BOOLEAN NOT NULL DEFAULT false;

-- The seeder never updates an existing plan row, so the paid plans are
-- enabled here; رایگان stays false.
UPDATE "subscription_plans" SET "loyalty" = true WHERE "key" IN ('plus', 'pro');

-- CreateTable
CREATE TABLE "points_ledger" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "orderId" UUID,
    "delta" INTEGER NOT NULL,
    "reason" "PointsReason" NOT NULL,
    "reference" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "points_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "points_ledger_reference_key" ON "points_ledger"("reference");

-- CreateIndex
CREATE INDEX "points_ledger_customerId_createdAt_idx" ON "points_ledger"("customerId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "points_ledger_userId_customerId_idx" ON "points_ledger"("userId", "customerId");

-- CreateIndex
CREATE INDEX "points_ledger_expiresAt_idx" ON "points_ledger"("expiresAt");

-- CreateIndex
CREATE INDEX "points_ledger_orderId_idx" ON "points_ledger"("orderId");

-- AddForeignKey
ALTER TABLE "points_ledger" ADD CONSTRAINT "points_ledger_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "points_ledger" ADD CONSTRAINT "points_ledger_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "points_ledger" ADD CONSTRAINT "points_ledger_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
