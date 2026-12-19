-- AlterEnum
ALTER TYPE "MenuTheme" ADD VALUE IF NOT EXISTS 'ocean';
ALTER TYPE "MenuTheme" ADD VALUE IF NOT EXISTS 'blossom';
ALTER TYPE "MenuTheme" ADD VALUE IF NOT EXISTS 'sunset';

-- CreateEnum
CREATE TYPE "MenuAccent" AS ENUM ('espresso', 'caramel', 'terracotta', 'sage', 'sky', 'plum', 'saffron', 'rose');

-- CreateEnum
CREATE TYPE "MenuCardStyle" AS ENUM ('list', 'grid', 'compact');

-- AlterTable
ALTER TABLE "menus" ADD COLUMN "accent" "MenuAccent",
ADD COLUMN "cardStyle" "MenuCardStyle";
