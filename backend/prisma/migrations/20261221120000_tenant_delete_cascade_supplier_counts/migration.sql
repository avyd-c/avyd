-- Tenant delete semantics for the supplier/counts tables (#502).
--
-- An inventory item hard-delete only happens as part of the tenant cascade
-- (the service soft-deletes). Its owned history must go with it rather than
-- blocking the delete; the 202612162* migrations reintroduced RESTRICT here,
-- which made DELETE /admin/user/:id fail for every tenant that had a
-- purchase-order line or a count line. The same fix was applied to the older
-- inventory tables in 20261129191000_tenant_delete_semantics.
ALTER TABLE "purchase_order_items"
  DROP CONSTRAINT "purchase_order_items_itemId_fkey";
ALTER TABLE "purchase_order_items"
  ADD CONSTRAINT "purchase_order_items_itemId_fkey"
  FOREIGN KEY ("itemId") REFERENCES "inventory_items"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "inventory_count_lines"
  DROP CONSTRAINT "inventory_count_lines_itemId_fkey";
ALTER TABLE "inventory_count_lines"
  ADD CONSTRAINT "inventory_count_lines_itemId_fkey"
  FOREIGN KEY ("itemId") REFERENCES "inventory_items"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
