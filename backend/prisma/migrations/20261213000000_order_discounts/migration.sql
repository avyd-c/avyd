-- #197: order-level promo codes, reusing DiscountCode with an explicit scope.
--
-- Additive only: one non-null boolean with a default (existing subscription
-- codes backfill to false, so orders refuse them and subscriptions keep
-- working), and two nullable columns on orders. A legacy order keeps
-- discountCode/discountCodeId NULL and reads exactly as before.
--
-- No index on orders.discountCodeId: the only read of it is by order id when a
-- cancellation releases the reservation, which already walks the primary key.
--
-- Rollback: restore the pre-migration dump. Dropping the columns by hand would
-- lose the promo snapshot and the reservation links; a dump restore keeps them.

-- AlterTable
ALTER TABLE "discount_codes" ADD COLUMN "applicableToOrders" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN "discountCode" TEXT,
ADD COLUMN "discountCodeId" UUID;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_discountCodeId_fkey" FOREIGN KEY ("discountCodeId") REFERENCES "discount_codes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
