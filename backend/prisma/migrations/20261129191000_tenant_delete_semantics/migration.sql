-- Tenant deletion semantics and the stock-proposal actor.
--
-- A stock proposal can be filed by the owner (a `users` row) or by an employee
-- (an `employees` row). The old single `proposedBy -> users` FK made an
-- employee proposal a P2003 at runtime. The actor is now two nullable FKs; the
-- wire keeps one `proposedBy` id, derived by the service.
ALTER TABLE "stock_proposals"
  DROP CONSTRAINT "stock_proposals_proposedBy_fkey";
ALTER TABLE "stock_proposals" DROP COLUMN "proposedBy";
ALTER TABLE "stock_proposals" ADD COLUMN "proposedByUserId" UUID;
ALTER TABLE "stock_proposals" ADD COLUMN "proposedByEmployeeId" UUID;
ALTER TABLE "stock_proposals"
  ADD CONSTRAINT "stock_proposals_proposedByUserId_fkey"
  FOREIGN KEY ("proposedByUserId") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "stock_proposals"
  ADD CONSTRAINT "stock_proposals_proposedByEmployeeId_fkey"
  FOREIGN KEY ("proposedByEmployeeId") REFERENCES "employees"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "stock_proposals_proposedByUserId_idx"
  ON "stock_proposals"("proposedByUserId");
CREATE INDEX "stock_proposals_proposedByEmployeeId_idx"
  ON "stock_proposals"("proposedByEmployeeId");

-- A ledger/version row may outlive the account that created it (for example an
-- admin-created adjustment for a tenant). The creator is optional and is
-- cleared when that account is deleted, instead of blocking the whole delete.
ALTER TABLE "inventory_transactions"
  ALTER COLUMN "createdBy" DROP NOT NULL;
ALTER TABLE "inventory_transactions"
  DROP CONSTRAINT "inventory_transactions_createdBy_fkey";
ALTER TABLE "inventory_transactions"
  ADD CONSTRAINT "inventory_transactions_createdBy_fkey"
  FOREIGN KEY ("createdBy") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "recipe_versions"
  ALTER COLUMN "createdBy" DROP NOT NULL;
ALTER TABLE "recipe_versions"
  DROP CONSTRAINT "recipe_versions_createdBy_fkey";
ALTER TABLE "recipe_versions"
  ADD CONSTRAINT "recipe_versions_createdBy_fkey"
  FOREIGN KEY ("createdBy") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- An inventory item hard-delete only happens as part of the tenant cascade
-- (the service soft-deletes). Its owned history must go with it rather than
-- blocking the delete; the alternative, RESTRICT, made DELETE /admin/user/:id
-- fail for every tenant that ever stocked an item.
ALTER TABLE "stock_batches"
  DROP CONSTRAINT "stock_batches_itemId_fkey";
ALTER TABLE "stock_batches"
  ADD CONSTRAINT "stock_batches_itemId_fkey"
  FOREIGN KEY ("itemId") REFERENCES "inventory_items"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "inventory_transactions"
  DROP CONSTRAINT "inventory_transactions_itemId_fkey";
ALTER TABLE "inventory_transactions"
  ADD CONSTRAINT "inventory_transactions_itemId_fkey"
  FOREIGN KEY ("itemId") REFERENCES "inventory_items"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "stock_proposals"
  DROP CONSTRAINT "stock_proposals_itemId_fkey";
ALTER TABLE "stock_proposals"
  ADD CONSTRAINT "stock_proposals_itemId_fkey"
  FOREIGN KEY ("itemId") REFERENCES "inventory_items"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "recipe_ingredients"
  DROP CONSTRAINT "recipe_ingredients_inventoryItemId_fkey";
ALTER TABLE "recipe_ingredients"
  ADD CONSTRAINT "recipe_ingredients_inventoryItemId_fkey"
  FOREIGN KEY ("inventoryItemId") REFERENCES "inventory_items"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
