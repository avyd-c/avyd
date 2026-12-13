-- #215: tenant-configurable expiry window for unconfirmed pending orders.
--
-- Additive only: one NOT NULL column with a default, so every existing tenant
-- gets the 60-minute window and no current read changes. Zero disables the
-- sweep for that tenant.
--
-- Generated offline with:
--   npx prisma migrate diff --from-schema <HEAD schema> \
--     --to-schema prisma/schema.prisma --script
--
-- Rollback: restore the pre-migration dump. Dropping the column by hand would
-- lose every tenant's configured window.

ALTER TABLE "users" ADD COLUMN "pendingOrderTtlMinutes" INTEGER NOT NULL DEFAULT 60;
