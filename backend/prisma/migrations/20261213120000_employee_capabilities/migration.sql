-- #257: employee capabilities (slice A of #200).
--
-- Additive only: one list column with an empty default. Every existing
-- employee keeps an empty grant, so a route that starts requiring a
-- capability denies them by default (default deny); owner/admin tokens are
-- never capability-limited and are unaffected.
--
-- The vocabulary lives in code (`EMPLOYEE_CAPABILITIES`), not in a PostgreSQL
-- enum: adding a capability is a code change, never a migration.
--
-- Rollback: restore the pre-migration dump. Dropping the column by hand would
-- lose the grants assigned after the deploy.

-- AlterTable
ALTER TABLE "employees" ADD COLUMN "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[];
