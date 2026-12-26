-- Replace the payment gateway: rename the gateway token column from its old
-- name to `trackId` on both payment tables, and rename the indexes Prisma
-- derived from the old column names to the names it derives from the new one.
-- Data is untouched: in-flight rows keep their token under the new name.

ALTER TABLE IF EXISTS "order_payment_intents" RENAME COLUMN "authority" TO "trackId";
ALTER INDEX IF EXISTS "order_payment_intents_authority_key" RENAME TO "order_payment_intents_trackId_key";

ALTER TABLE "user_subscriptions" RENAME COLUMN "authority" TO "trackId";
ALTER INDEX "user_subscriptions_authority_idx" RENAME TO "user_subscriptions_trackId_idx";
