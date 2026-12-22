-- #504: a blocking reservation claims its table for the half-open window
-- [startsAt, endsAt). The service counts overlaps before the insert, but a
-- check is not a lock: two concurrent bookings can both count zero and both
-- commit. This exclusion constraint is the authority - the database refuses a
-- second blocking row for the same table and an overlapping window whatever
-- the interleaving or isolation level - and the service maps its violation
-- back to the same 409 (table.reservation_overlap) the sequential check
-- returns.
--
-- btree_gist supplies the GiST equality operator class for the uuid "tableId"
-- (pinned to public, the schema of every Prisma-managed object, so the
-- operator class is always on the default search path). tstzrange keeps its
-- default [) bounds, exactly the semantics of the repository probe
-- (startsAt < newEndsAt AND endsAt > newStartsAt), so a booking that ends when
-- the next begins does not conflict.
--
-- The predicate is `status <> 'cancelled'`, which is exactly how
-- blockingReservationStatuses() in src/table/reservation-status.ts is defined
-- (every ReservationStatus except 'cancelled'): it matches that function by
-- construction and fails closed - a status added to the enum blocks - instead
-- of silently releasing the table.
--
-- Prisma cannot model EXCLUDE, so this constraint exists only in migration
-- history and schema.prisma stays unchanged; `prisma migrate diff` ignores it
-- (like CHECK constraints), so it reports no difference. If pre-existing rows
-- already overlap (only possible through the race this closes), the ALTER
-- fails; reconcile them first, e.g.:
--   SELECT a.id, b.id FROM "reservations" a JOIN "reservations" b
--     ON a."tableId" = b."tableId" AND a.id < b.id
--    AND a.status <> 'cancelled' AND b.status <> 'cancelled'
--    AND a."startsAt" < b."endsAt" AND a."endsAt" > b."startsAt";
--
-- Rollback: ALTER TABLE "reservations" DROP CONSTRAINT "reservations_no_overlap";
-- (the extension may stay).

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;

ALTER TABLE "reservations"
  ADD CONSTRAINT "reservations_no_overlap"
  EXCLUDE USING gist (
    "tableId" WITH =,
    tstzrange("startsAt", "endsAt") WITH &&
  )
  WHERE (status <> 'cancelled');
