-- Integrity constraints Prisma cannot express in schema.prisma.
--
-- These encode invariants the services already enforce (qty >= 1, stars 1..5,
-- non-negative money) at the database boundary too. With Mongo, a bug or a
-- manual write could store any of these; PostgreSQL refuses it.
--
-- The tables have no production data yet: this migration is part of the
-- initial cut-over, not an in-place retrofit.

-- ── users ───────────────────────────────────────────────────────────────────
ALTER TABLE users
  ADD CONSTRAINT users_phone_format
  CHECK (phonenumber ~ '^09[0-9]{9}$');

ALTER TABLE users
  ADD CONSTRAINT users_seating_capacity_nonnegative
  CHECK ("seatingCapacity" IS NULL OR "seatingCapacity" >= 0);

-- ── catalogue ───────────────────────────────────────────────────────────────
ALTER TABLE items
  ADD CONSTRAINT items_price_nonnegative CHECK (price >= 0);

-- ── orders ──────────────────────────────────────────────────────────────────
ALTER TABLE orders
  ADD CONSTRAINT orders_money_nonnegative
  CHECK (subtotal >= 0 AND discount >= 0 AND total >= 0);

ALTER TABLE orders
  ADD CONSTRAINT orders_eta_minutes_range
  CHECK ("etaMinutes" IS NULL OR "etaMinutes" BETWEEN 1 AND 480);

ALTER TABLE order_items
  ADD CONSTRAINT order_items_values_nonnegative
  CHECK (qty >= 1 AND "unitPriceSnapshot" >= 0 AND "lineTotal" >= 0);

ALTER TABLE order_item_options
  ADD CONSTRAINT order_item_options_price_nonnegative
  CHECK ("priceDelta" >= 0);

ALTER TABLE order_stock_debits
  ADD CONSTRAINT order_stock_debits_values_nonnegative
  CHECK ("qtyBase" >= 0 AND "unitCost" >= 0);

ALTER TABLE customer_debts
  ADD CONSTRAINT customer_debts_amounts_nonnegative
  CHECK (total >= 0 AND paid >= 0);

-- ── employees / registers / shifts ──────────────────────────────────────────
ALTER TABLE shifts
  ADD CONSTRAINT shifts_cash_nonnegative
  CHECK (
    "openingCash" >= 0
    AND ("closingCash" IS NULL OR "closingCash" >= 0)
    AND "cashSalesTotal" >= 0
    AND "expectedCash" >= 0
    AND "orderCount" >= 0
  );

-- ── inventory ───────────────────────────────────────────────────────────────
ALTER TABLE inventory_items
  ADD CONSTRAINT inventory_items_min_stock_nonnegative
  CHECK ("minStock" >= 0);

ALTER TABLE stock_batches
  ADD CONSTRAINT stock_batches_quantities_nonnegative
  CHECK ("initialQty" >= 0 AND "remainingQty" >= 0);

ALTER TABLE stock_batches
  ADD CONSTRAINT stock_batches_costs_nonnegative
  CHECK ("unitCost" >= 0 AND "totalCost" >= 0);

ALTER TABLE inventory_transactions
  ADD CONSTRAINT inventory_transactions_qty_positive
  CHECK ("qtyBase" > 0);

ALTER TABLE inventory_transactions
  ADD CONSTRAINT inventory_transactions_costs_nonnegative
  CHECK ("unitCost" >= 0 AND "totalCost" >= 0);

ALTER TABLE stock_proposals
  ADD CONSTRAINT stock_proposals_qty_positive CHECK (qty > 0);

ALTER TABLE recipe_ingredients
  ADD CONSTRAINT recipe_ingredients_quantities_nonnegative
  CHECK (qty >= 0 AND "qtyBase" >= 0);

ALTER TABLE recipe_version_ingredients
  ADD CONSTRAINT recipe_version_ingredients_quantities_nonnegative
  CHECK (qty >= 0 AND "qtyBase" >= 0);

-- ── subscriptions ───────────────────────────────────────────────────────────
ALTER TABLE subscription_plans
  ADD CONSTRAINT subscription_plans_price_nonnegative
  CHECK (price >= 0 AND "sortOrder" >= 1);

ALTER TABLE subscription_plans
  ADD CONSTRAINT subscription_plans_limits_nonnegative
  CHECK (
    ("menus" IS NULL OR "menus" >= 0)
    AND ("categories" IS NULL OR "categories" >= 0)
    AND ("items" IS NULL OR "items" >= 0)
    AND ("aiRequestsPerMonth" IS NULL OR "aiRequestsPerMonth" >= 0)
    AND ("employees" IS NULL OR "employees" >= 0)
    AND ("cashRegisters" IS NULL OR "cashRegisters" >= 0)
  );

ALTER TABLE subscription_durations
  ADD CONSTRAINT subscription_durations_month_choices
  CHECK ("durationInMonths" IN (1, 3, 6, 12));

ALTER TABLE subscription_durations
  ADD CONSTRAINT subscription_durations_price_nonnegative
  CHECK (price >= 0);

ALTER TABLE user_subscriptions
  ADD CONSTRAINT user_subscriptions_amounts_nonnegative
  CHECK ("pricePaid" >= 0 AND "durationInMonths" > 0);

ALTER TABLE user_subscriptions
  ADD CONSTRAINT user_subscriptions_dates_ordered
  CHECK ("endDate" > "startDate");

ALTER TABLE discount_codes
  ADD CONSTRAINT discount_codes_values_nonnegative
  CHECK (value >= 0 AND "usedCount" >= 0 AND ("maxUses" IS NULL OR "maxUses" >= 1));

ALTER TABLE ai_usages
  ADD CONSTRAINT ai_usages_count_nonnegative CHECK (count >= 0);

-- ── media / ratings ─────────────────────────────────────────────────────────
ALTER TABLE media
  ADD CONSTRAINT media_dimensions_positive
  CHECK (size >= 1 AND width >= 1 AND height >= 1);

ALTER TABLE ratings
  ADD CONSTRAINT ratings_stars_range CHECK (stars BETWEEN 1 AND 5);
