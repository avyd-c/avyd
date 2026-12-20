-- #463: a web-push endpoint identifies one browser subscription, not one
-- account, so the unique key moves from (userId, endpoint) to endpoint alone.
--
-- An existing database may already hold the same endpoint under several
-- accounts (each account's subscribe used to insert its own row). Before the
-- unique index can be created, keep exactly one row per endpoint and delete
-- the rest: the newest by `updatedAt`, with `id` as a deterministic tie-break
-- for rows written in the same millisecond. The kept row is then re-owned by
-- whoever subscribes next (PushSubscriptionRepository.upsert sets userId).
--
-- The index changes are the output shape of:
--   npx prisma migrate diff --from-schema <old> --to-schema prisma/schema.prisma --script
-- written by hand in a session without a shell; re-run it and compare before
-- applying.

WITH "ranked" AS (
    SELECT
        "id",
        ROW_NUMBER() OVER (
            PARTITION BY "endpoint"
            ORDER BY "updatedAt" DESC, "id" DESC
        ) AS "position"
    FROM "push_subscriptions"
)
DELETE FROM "push_subscriptions"
WHERE "id" IN (SELECT "id" FROM "ranked" WHERE "position" > 1);

-- DropIndex
DROP INDEX "push_subscriptions_userId_endpoint_key";

-- CreateIndex
CREATE UNIQUE INDEX "push_subscriptions_endpoint_key" ON "push_subscriptions"("endpoint");
