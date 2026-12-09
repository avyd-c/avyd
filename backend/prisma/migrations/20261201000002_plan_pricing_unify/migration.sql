-- Unify plan names and base prices with the new catalogue defaults.
-- Only rows that still carry the old default name/price are rewritten, so an
-- admin's deliberate edit (a different name or a custom price) survives.
UPDATE "subscription_plans"
SET "name" = 'پلن رایگان'
WHERE "key" = 'free' AND "name" IN ('رایگان', 'پلن رایگان');

UPDATE "subscription_plans"
SET "name" = 'پلن پلاس', "price" = 450000
WHERE "key" = 'plus' AND "price" = 129000;

UPDATE "subscription_plans"
SET "name" = 'پلن پرو', "price" = 980000
WHERE "key" = 'pro' AND "price" = 399000;

-- Name-only refresh for rows an admin re-priced but never renamed.
UPDATE "subscription_plans"
SET "name" = 'پلن پلاس'
WHERE "key" = 'plus' AND "name" = 'پلاس';

UPDATE "subscription_plans"
SET "name" = 'پلن پرو'
WHERE "key" = 'pro' AND "name" = 'پرو';

-- Drop the purchasable durations of the three seeded plans so the boot-time
-- seeder recreates them from the (possibly updated) plan price, applying the
-- new 6-month / 1-year discounts. No user_subscriptions row references a
-- duration, so this is safe.
DELETE FROM "subscription_durations"
WHERE "planId" IN (
  SELECT "id" FROM "subscription_plans" WHERE "key" IN ('free', 'plus', 'pro')
);