-- Indexes PostgreSQL does not create for foreign keys automatically.
--
-- The service reads that motivated each one:
--   order children        -> include by orderId on every order response
--   shift history         -> employee/register reports and "open shift" lookups
--   recipe children       -> upsert/version reads and inventory reversals
--   subscription history  -> owner and plan lists
--   employee registers    -> the join table's reverse lookup by register

CREATE INDEX "menus_userId_idx" ON "menus"("userId");
CREATE INDEX "categories_menuId_idx" ON "categories"("menuId");
CREATE INDEX "items_categoryId_idx" ON "items"("categoryId");
CREATE INDEX "item_option_groups_itemId_idx" ON "item_option_groups"("itemId");
CREATE INDEX "item_options_groupId_idx" ON "item_options"("groupId");

CREATE INDEX "shifts_employeeId_idx" ON "shifts"("employeeId");
CREATE INDEX "shifts_cashRegisterId_idx" ON "shifts"("cashRegisterId");

CREATE INDEX "order_items_orderId_idx" ON "order_items"("orderId");
CREATE INDEX "order_item_options_orderItemId_idx" ON "order_item_options"("orderItemId");
CREATE INDEX "order_status_entries_orderId_idx" ON "order_status_entries"("orderId");
CREATE INDEX "order_stock_debits_orderId_idx" ON "order_stock_debits"("orderId");
CREATE INDEX "order_stock_debits_batchId_idx" ON "order_stock_debits"("batchId");

CREATE INDEX "stock_batches_userId_idx" ON "stock_batches"("userId");
CREATE INDEX "inventory_transactions_batchId_idx" ON "inventory_transactions"("batchId");

CREATE INDEX "recipes_userId_idx" ON "recipes"("userId");
CREATE INDEX "recipe_ingredients_recipeId_idx" ON "recipe_ingredients"("recipeId");
CREATE INDEX "recipe_ingredients_inventoryItemId_idx" ON "recipe_ingredients"("inventoryItemId");
CREATE INDEX "recipe_versions_userId_idx" ON "recipe_versions"("userId");
CREATE INDEX "recipe_versions_menuItemId_idx" ON "recipe_versions"("menuItemId");
CREATE INDEX "recipe_version_ingredients_versionId_idx" ON "recipe_version_ingredients"("versionId");
CREATE INDEX "recipe_version_ingredients_inventoryItemId_idx" ON "recipe_version_ingredients"("inventoryItemId");

CREATE INDEX "user_subscriptions_userId_idx" ON "user_subscriptions"("userId");
CREATE INDEX "user_subscriptions_planId_idx" ON "user_subscriptions"("planId");

CREATE INDEX "assistant_conversation_turns_conversationId_idx" ON "assistant_conversation_turns"("conversationId");
CREATE INDEX "audit_logs_targetId_idx" ON "audit_logs"("targetId");
CREATE INDEX "complaints_orderId_idx" ON "complaints"("orderId");
CREATE INDEX "employee_cash_registers_cashRegisterId_idx" ON "employee_cash_registers"("cashRegisterId");
