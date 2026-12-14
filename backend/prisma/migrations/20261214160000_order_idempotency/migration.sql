-- #290: idempotent order creation (slice 2 of #212).
-- Additive only. NULLS DISTINCT is the PostgreSQL default, so keyless orders stay unlimited.
ALTER TABLE "orders" ADD COLUMN "idempotencyKey" TEXT;
ALTER TABLE "orders" ADD COLUMN "idempotencyFingerprint" TEXT;
CREATE UNIQUE INDEX "orders_userId_idempotencyKey_key" ON "orders"("userId", "idempotencyKey");
