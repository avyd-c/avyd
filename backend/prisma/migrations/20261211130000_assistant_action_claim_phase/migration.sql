-- #15: the claim is a phase, not the outcome. Additive only: existing rows
-- keep their `applied` / `dismissed` / null status; no backfill or rewrite.
ALTER TYPE "AssistantActionStatus" ADD VALUE 'executing';

ALTER TABLE "assistant_conversation_turns"
  ADD COLUMN "claimedAt" TIMESTAMPTZ(3);
