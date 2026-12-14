-- #295: public complaint status page + owner "notify customer".
--
-- Additive only: two nullable columns and one unique index.
--
-- lookupTokenHash stores sha256(raw lookup token) as hex. The raw token is
-- returned to the customer once at submission and never persisted, so a
-- database read cannot be replayed against the public route. Pre-migration
-- rows keep NULL; PostgreSQL allows many NULLs in a unique index.
--
-- repliedAt records when the latest non-empty reply was stored: a new reply
-- overwrites it, which is what the public page should show. Legacy replies
-- keep NULL and the reply text stays the source of truth for "answered".
--
-- Rollback: restore the pre-migration dump (dropping the columns would lose
-- the token hashes and reply timestamps a dump restore keeps).

-- AlterTable
ALTER TABLE "complaints" ADD COLUMN "lookupTokenHash" TEXT;
ALTER TABLE "complaints" ADD COLUMN "repliedAt" TIMESTAMPTZ(3);

-- CreateIndex
CREATE UNIQUE INDEX "complaints_lookupTokenHash_key" ON "complaints"("lookupTokenHash");
