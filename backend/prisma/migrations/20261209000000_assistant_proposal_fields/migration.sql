-- W0-03: bind a confirmed write to the exact proposal turn it came from.
-- Additive only: existing turns have no hashes and are treated as legacy.
ALTER TABLE "assistant_conversation_turns"
  ADD COLUMN "argsHash" TEXT,
  ADD COLUMN "recipeHash" TEXT,
  ADD COLUMN "riskLevel" INTEGER,
  ADD COLUMN "expiresAt" TIMESTAMPTZ(3);
