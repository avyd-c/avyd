-- #317: push device registration (FCM tokens per user/session).
--
-- Additive only: one new enum and one new tenant-owned table. `userId`
-- cascades with the business (the tenant-root convention) and `token` is
-- globally unique, so one token is one row no matter how many accounts it
-- travels between. No existing column changes, so every current push
-- subscription reads exactly as before.
--
-- The exact diff was hand-written in a session without a shell; it is the
-- output shape of:
--   npx prisma migrate diff --from-schema <HEAD schema> \
--     --to-schema prisma/schema.prisma --script
-- Re-run that command and compare before applying.
--
-- Rollback: restore the pre-migration dump. Dropping the table by hand would
-- lose every registered device token with no way to re-derive it.

-- CreateEnum
CREATE TYPE "DevicePlatform" AS ENUM ('android');

-- CreateTable
CREATE TABLE "devices" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "platform" "DevicePlatform" NOT NULL DEFAULT 'android',
    "sessionId" TEXT,
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "devices_token_key" ON "devices"("token");

-- CreateIndex
CREATE INDEX "devices_userId_revokedAt_idx" ON "devices"("userId", "revokedAt");

-- CreateIndex
CREATE INDEX "devices_userId_sessionId_idx" ON "devices"("userId", "sessionId");

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
