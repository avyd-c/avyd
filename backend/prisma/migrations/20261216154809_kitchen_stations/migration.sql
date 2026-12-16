-- AlterTable
ALTER TABLE "items" ADD COLUMN     "stationId" UUID;

-- CreateTable
CREATE TABLE "stations" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "stations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stations_ownerId_isActive_idx" ON "stations"("ownerId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "stations_ownerId_name_key" ON "stations"("ownerId", "name");

-- CreateIndex
CREATE INDEX "items_stationId_idx" ON "items"("stationId");

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stations" ADD CONSTRAINT "stations_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
