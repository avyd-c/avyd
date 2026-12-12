-- #194: tenant-scoped Customer entity for the CRM foundation.
--
-- Additive only: one new table and two nullable foreign keys. Existing orders
-- and debt rows keep working with customerId NULL; the order flow fills them
-- in from the customer phone from now on.
--
-- The unique pair [userId, phone] is the tenant identity of a customer. The
-- row is soft-deleted (deletedAt), so the pair still covers deleted rows and a
-- repeated phone restores the row instead of inserting a duplicate.
--
-- Rollback: restore the pre-migration dump. Dropping the two columns and the
-- table by hand would lose the customer links, which a dump restore keeps.

-- CreateTable
CREATE TABLE "customers" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "preferences" JSONB,
    "deletedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customers_userId_deletedAt_idx" ON "customers"("userId", "deletedAt");

-- CreateIndex
CREATE INDEX "customers_userId_name_idx" ON "customers"("userId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "customers_userId_phone_key" ON "customers"("userId", "phone");

-- AlterTable
ALTER TABLE "orders" ADD COLUMN "customerId" UUID;

-- AlterTable
ALTER TABLE "customer_debts" ADD COLUMN "customerId" UUID;

-- CreateIndex
CREATE INDEX "orders_customerId_idx" ON "orders"("customerId");

-- CreateIndex
CREATE INDEX "customer_debts_customerId_idx" ON "customer_debts"("customerId");

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_debts" ADD CONSTRAINT "customer_debts_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
