-- Per-plan media storage quota in bytes (NULL = unlimited). Existing rows keep
-- their limits; only the new ceiling is backfilled from the seed values so a
-- deploy that already customized plans is not rewritten.
ALTER TABLE "subscription_plans" ADD COLUMN "storageBytes" INTEGER;

UPDATE "subscription_plans" SET "storageBytes" = 104857600 WHERE "key" = 'free' AND "storageBytes" IS NULL;
UPDATE "subscription_plans" SET "storageBytes" = 1073741824 WHERE "key" = 'plus' AND "storageBytes" IS NULL;
