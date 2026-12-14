-- #278: reservations and the walk-in waitlist (slice B of #202).
--
-- Additive only: two tenant-owned tables, their FKs, two status enums and two
-- AuditTarget labels. `userId` cascades with the business (the tenant-root
-- convention). A reservation's `tableId` is SetNull, never Cascade: deleting a
-- table must not silently delete a guest's booking, the booking survives
-- unassigned so staff can still call the customer.
--
-- The exact diff was hand-written in a session without a shell; it is the
-- output shape of:
--   npx prisma migrate diff --from-schema <HEAD schema> \
--     --to-schema prisma/schema.prisma --script
-- Re-run that command and compare before applying.
--
-- Rollback: restore the pre-migration dump. Dropping the tables by hand would
-- lose every booking and waitlist entry.

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('pending', 'confirmed', 'seated', 'cancelled', 'no_show');

-- CreateEnum
CREATE TYPE "WaitlistStatus" AS ENUM ('waiting', 'seated', 'cancelled');

-- AlterEnum
ALTER TYPE "AuditTarget" ADD VALUE IF NOT EXISTS 'reservation';
ALTER TYPE "AuditTarget" ADD VALUE IF NOT EXISTS 'waitlist';

-- CreateTable
CREATE TABLE "reservations" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tableId" UUID,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL DEFAULT '',
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "partySize" INTEGER NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "status" "ReservationStatus" NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "waitlist_entries" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL DEFAULT '',
    "partySize" INTEGER NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "status" "WaitlistStatus" NOT NULL DEFAULT 'waiting',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "waitlist_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "reservations_userId_startsAt_idx" ON "reservations"("userId", "startsAt");

-- CreateIndex
CREATE INDEX "reservations_tableId_startsAt_idx" ON "reservations"("tableId", "startsAt");

-- CreateIndex
CREATE INDEX "waitlist_entries_userId_status_createdAt_idx" ON "waitlist_entries"("userId", "status", "createdAt");

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "tables"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
