-- Remove the online order payment flow (#311): the order_payment_intents
-- table, its status enum, and the `online` tender method.
--
-- The tenders ledger itself is kept, minus the `online` method. There is
-- deliberately NO DELETE on order_tenders: a historic `online` tender row
-- makes the enum cast below fail and aborts the migration, so ledger
-- history is never silently discarded — such rows must be reconciled by
-- hand before this migration can run.
--
-- Rollback: restore the pre-migration dump. Recreating the intents table
-- would lose the gateway authority each in-flight payment was identified by.

-- DropTable
DROP TABLE "order_payment_intents";

-- DropEnum
DROP TYPE "OrderPaymentIntentStatus";

-- RebuildEnum OrderTenderMethod without 'online' (PostgreSQL cannot remove
-- an enum value in place, so the type is replaced and the column recast).
CREATE TYPE "OrderTenderMethod_new" AS ENUM ('cash', 'card', 'credit');
ALTER TABLE "order_tenders" ALTER COLUMN "method" TYPE "OrderTenderMethod_new" USING ("method"::text::"OrderTenderMethod_new");
DROP TYPE "OrderTenderMethod";
ALTER TYPE "OrderTenderMethod_new" RENAME TO "OrderTenderMethod";
