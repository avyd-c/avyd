-- Hot foreign keys PostgreSQL does not index automatically.
--
--   orders(cashRegisterId, createdAt DESC) - shift close cash/sales reports
--   orders(employeeId, createdAt DESC)     - per-employee performance report
--   orders(menuId), order_items(menuItemId) - SetNull checks on menu/item delete
--   employees(ownerId, createdAt DESC), cash_registers(ownerId, createdAt DESC)
--                                        - owner-scoped lists ordered by createdAt
--
-- Forward-only and non-destructive: this file only creates indexes.

-- CreateIndex
CREATE INDEX "cash_registers_ownerId_createdAt_idx" ON "cash_registers"("ownerId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "employees_ownerId_createdAt_idx" ON "employees"("ownerId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "orders_cashRegisterId_createdAt_idx" ON "orders"("cashRegisterId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "orders_employeeId_createdAt_idx" ON "orders"("employeeId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "orders_menuId_idx" ON "orders"("menuId");

-- CreateIndex
CREATE INDEX "order_items_menuItemId_idx" ON "order_items"("menuItemId");
