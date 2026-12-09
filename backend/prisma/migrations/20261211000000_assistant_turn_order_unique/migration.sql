-- W0-12: one position per turn inside a thread.
-- Existing turns may share a sortOrder (two concurrent appends before this
-- migration), so the rows are renumbered in stored order first. ROW_NUMBER
-- assigns a distinct value to every row of a partition, so the unique index
-- below can always be created.
--
-- Rollback: restore the pre-migration dump. Reversing by hand would mean
-- dropping the index and restoring the old positions, which cannot be
-- reconstructed once the renumbering has run.

WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY "conversationId"
      ORDER BY "sortOrder" ASC, "createdAt" ASC, id ASC
    ) - 1 AS position
  FROM "assistant_conversation_turns"
)
UPDATE "assistant_conversation_turns" AS turn
SET "sortOrder" = ranked.position
FROM ranked
WHERE turn.id = ranked.id
  AND turn."sortOrder" <> ranked.position;

CREATE UNIQUE INDEX "assistant_conversation_turns_conversationId_sortOrder_key"
  ON "assistant_conversation_turns"("conversationId", "sortOrder");
