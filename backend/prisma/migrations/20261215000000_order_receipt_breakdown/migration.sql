-- #309: order receipt breakdown and tenant-scoped rates.
--
-- Additive only: five NOT NULL columns with a zero default, so every existing
-- order keeps reading total = subtotal - discount exactly as before and every
-- existing tenant charges nothing. No backfill.
--
-- Generated offline with:
--   npx prisma migrate diff --from-schema <HEAD schema> \
--     --to-schema prisma/schema.prisma --script
--
-- Rollback: restore the pre-migration dump. Dropping the columns by hand would
-- lose every frozen receipt already recorded.

ALTER TABLE "orders" ADD COLUMN "serviceCharge" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "orders" ADD COLUMN "tax" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "orders" ADD COLUMN "tip" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "users" ADD COLUMN "serviceChargeRate" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "users" ADD COLUMN "taxRate" INTEGER NOT NULL DEFAULT 0;
