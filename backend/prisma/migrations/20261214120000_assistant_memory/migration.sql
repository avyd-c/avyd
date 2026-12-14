-- #265 (W1-01): bounded per-conversation memory for follow-up questions.
-- Additive and nullable: existing threads keep no memory and read as empty.
--
-- This is the expected diff of `memory Json?` on AssistantConversation; confirm
-- it before applying with:
--   npx prisma migrate diff \
--     --from-schema <HEAD schema> \
--     --to-schema prisma/schema.prisma \
--     --script
-- Rollback: restore the pre-migration dump (or drop the column; memory is
-- derived data, so after a rollback the column starts empty and accumulates
-- again from the next successful turn).

ALTER TABLE "assistant_conversations" ADD COLUMN "memory" JSONB;
