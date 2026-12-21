-- #501: an employee JWT carries userId = employees.id, but the inventory
-- actor columns were users FKs, so an employee holding inventory:write could
-- never submit/approve a count or receive a purchase order: PostgreSQL
-- rejected the write with a foreign-key error (400 common.invalid_reference).
--
-- Keep the users FK for owner/admin actors (their userId IS the ownerId) and
-- store an employee actor in its own nullable column, the split StockProposal
-- already uses (#145). SetNull mirrors Prisma's onDelete: SetNull so deleting
-- an employee never deletes the history it signed.

-- AlterTable
ALTER TABLE "inventory_counts" ADD COLUMN "countedByEmployeeId" UUID;
ALTER TABLE "inventory_counts" ADD COLUMN "approvedByEmployeeId" UUID;
ALTER TABLE "inventory_transactions" ADD COLUMN "createdByEmployeeId" UUID;

-- CreateIndex
CREATE INDEX "inventory_counts_countedByEmployeeId_idx" ON "inventory_counts"("countedByEmployeeId");
CREATE INDEX "inventory_counts_approvedByEmployeeId_idx" ON "inventory_counts"("approvedByEmployeeId");
CREATE INDEX "inventory_transactions_createdByEmployeeId_idx" ON "inventory_transactions"("createdByEmployeeId");

-- AddForeignKey
ALTER TABLE "inventory_counts" ADD CONSTRAINT "inventory_counts_countedByEmployeeId_fkey" FOREIGN KEY ("countedByEmployeeId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "inventory_counts" ADD CONSTRAINT "inventory_counts_approvedByEmployeeId_fkey" FOREIGN KEY ("approvedByEmployeeId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "inventory_transactions" ADD CONSTRAINT "inventory_transactions_createdByEmployeeId_fkey" FOREIGN KEY ("createdByEmployeeId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;
