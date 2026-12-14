-- #277: dining-room floor sections and tables (slice A of #202).
--
-- Additive only: two new tenant-owned tables, their FKs and two AuditTarget
-- labels. `userId` cascades with the business (the tenant-root convention);
-- a table's floor section is set to NULL when the section is deleted, so a
-- floor-plan edit never deletes a table. The new enum labels are only declared
-- here, never used inside this migration.
--
-- The exact diff was hand-written in a session without a shell; it is the
-- output shape of:
--   npx prisma migrate diff --from-schema <HEAD schema> \
--     --to-schema prisma/schema.prisma --script
-- Re-run that command and compare before applying.
--
-- Rollback: restore the pre-migration dump. Dropping the tables by hand would
-- lose every mapped table and floor section.

-- AlterEnum
ALTER TYPE "AuditTarget" ADD VALUE IF NOT EXISTS 'table';
ALTER TYPE "AuditTarget" ADD VALUE IF NOT EXISTS 'floor_section';

-- CreateTable
CREATE TABLE "floor_sections" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "floor_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tables" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "floorSectionId" UUID,
    "label" TEXT NOT NULL,
    "labelKey" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tables_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "floor_sections_userId_sortOrder_idx" ON "floor_sections"("userId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "tables_userId_labelKey_key" ON "tables"("userId", "labelKey");

-- CreateIndex
CREATE INDEX "tables_userId_isActive_idx" ON "tables"("userId", "isActive");

-- CreateIndex
CREATE INDEX "tables_floorSectionId_idx" ON "tables"("floorSectionId");

-- AddForeignKey
ALTER TABLE "floor_sections" ADD CONSTRAINT "floor_sections_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tables" ADD CONSTRAINT "tables_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tables" ADD CONSTRAINT "tables_floorSectionId_fkey" FOREIGN KEY ("floorSectionId") REFERENCES "floor_sections"("id") ON DELETE SET NULL ON UPDATE CASCADE;
