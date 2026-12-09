-- The purchase catalogue sells exactly 1, 6 and 12 months. The 3-month term
-- was withdrawn, so a duration row for it must not survive: the purchase flow
-- rejects it by durationInMonths, and leaving the row would only mislead a
-- direct DB read. These rows are a denormalized mirror, not the offer.
--
-- Deleting them is safe because no subscription row references a duration:
-- "user_subscriptions" carries planId -> subscription_plans and a
-- durationInMonths column of its own, so a historical 3-month subscription
-- keeps its term (and renew() keeps extending it at the plain monthly rate).
DELETE FROM "subscription_durations"
WHERE "durationInMonths" NOT IN (1, 6, 12);

-- Re-price the surviving terms from the plan's CURRENT stored price (an admin
-- may have edited it) with the same arithmetic as durationPrice() in
-- src/subscription/subscription.constants.ts:
--   1 month   = price
--   6 months  = ROUND(price * 6 * 0.9)    (10% off)
--   12 months = ROUND(price * 12 * 0.8)   (20% off)
-- The multiplier is 27/5 or 48/5, so an integer price never lands on a
-- half-Toman and this matches Math.round exactly. `subscription_plans`.`price`
-- stays the authority: purchase, discount-quote and renewal charge from it, so
-- an admin price edit does not have to rewrite these rows.
UPDATE "subscription_durations" AS d
SET "price" = CASE d."durationInMonths"
    WHEN 1 THEN p."price"
    WHEN 6 THEN ROUND(p."price" * 6 * 0.9)::int
    WHEN 12 THEN ROUND(p."price" * 12 * 0.8)::int
  END
FROM "subscription_plans" AS p
WHERE d."planId" = p."id"
  AND p."key" IN ('free', 'plus', 'pro')
  AND d."durationInMonths" IN (1, 6, 12);
