-- #475: chronological access paths for the owner list and the admin /
-- retention ranges, which had no usable index on `orders`.
-- CreateIndex
CREATE INDEX "orders_userId_createdAt_idx" ON "orders"("userId", "createdAt" DESC);
-- CreateIndex
CREATE INDEX "orders_createdAt_idx" ON "orders"("createdAt" DESC);
