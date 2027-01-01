-- Blog platform: posts, immutable revisions, categories, author profiles,
-- staged media assets and the slug history table.
--
-- Additive only: six new tables, seven new enums and one new AuditTarget
-- value ('blog'). Published pointers on blog_posts are denormalised at
-- publish/unpublish so the public list, category counts and the sitemap
-- never join the revision history.
--
-- Verified statement-for-statement against
--   npx prisma migrate diff --from-schema <before.prisma> \
--     --to-schema prisma/schema.prisma --script
-- (only delta: ADD VALUE uses IF NOT EXISTS) and applied cleanly by
-- `prisma migrate deploy` on a fresh PostgreSQL 16 database.
--
-- Rollback: restore the pre-migration dump. Dropping the tables by hand
-- would lose the published revision history.

-- CreateEnum
CREATE TYPE "BlogPostState" AS ENUM ('draft', 'published');

-- CreateEnum
CREATE TYPE "BlogRevisionReviewState" AS ENUM ('draft', 'in_review', 'approved');

-- CreateEnum
CREATE TYPE "BlogIndexingPolicy" AS ENUM ('index', 'noindex');

-- CreateEnum
CREATE TYPE "BlogCategoryState" AS ENUM ('draft', 'published');

-- CreateEnum
CREATE TYPE "BlogSlugScope" AS ENUM ('article', 'category');

-- CreateEnum
CREATE TYPE "BlogSlugKind" AS ENUM ('active', 'history');

-- CreateEnum
CREATE TYPE "BlogAssetState" AS ENUM ('staged', 'active');

-- AlterEnum
ALTER TYPE "AuditTarget" ADD VALUE IF NOT EXISTS 'blog';

-- CreateTable
CREATE TABLE "blog_posts" (
    "id" UUID NOT NULL,
    "state" "BlogPostState" NOT NULL DEFAULT 'draft',
    "workingRevisionId" UUID,
    "publishedRevisionId" UUID,
    "publishedCategoryId" UUID,
    "publishedIndexingPolicy" "BlogIndexingPolicy",
    "firstPublishedAt" TIMESTAMPTZ(3),
    "lastPublicContentChangeAt" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "lastPublishIdempotencyKey" TEXT,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "blog_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blog_categories" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "state" "BlogCategoryState" NOT NULL DEFAULT 'draft',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "blog_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blog_assets" (
    "id" UUID NOT NULL,
    "state" "BlogAssetState" NOT NULL DEFAULT 'staged',
    "objectKey" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "byteSize" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "blog_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blog_author_profiles" (
    "id" UUID NOT NULL,
    "displayName" TEXT NOT NULL,
    "bio" TEXT,
    "avatarAssetId" UUID,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "blog_author_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blog_revisions" (
    "id" UUID NOT NULL,
    "postId" UUID NOT NULL,
    "revisionNo" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "excerpt" TEXT NOT NULL,
    "bodyMarkdown" TEXT NOT NULL,
    "contentSchemaVersion" INTEGER NOT NULL DEFAULT 1,
    "seoTitle" TEXT,
    "seoDescription" TEXT,
    "indexingPolicy" "BlogIndexingPolicy" NOT NULL DEFAULT 'index',
    "noindexReason" TEXT,
    "primaryCategoryId" UUID NOT NULL,
    "authorProfileId" UUID NOT NULL,
    "coverAssetId" UUID,
    "coverAlt" TEXT NOT NULL DEFAULT '',
    "reviewState" "BlogRevisionReviewState" NOT NULL DEFAULT 'draft',
    "approvedAt" TIMESTAMPTZ(3),
    "approvedBy" TEXT,
    "createdBy" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "blog_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blog_slugs" (
    "id" UUID NOT NULL,
    "scope" "BlogSlugScope" NOT NULL,
    "slug" TEXT NOT NULL,
    "kind" "BlogSlugKind" NOT NULL,
    "postId" UUID,
    "categoryId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "blog_slugs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "blog_posts_workingRevisionId_key" ON "blog_posts"("workingRevisionId");

-- CreateIndex
CREATE UNIQUE INDEX "blog_posts_publishedRevisionId_key" ON "blog_posts"("publishedRevisionId");

-- CreateIndex
CREATE INDEX "blog_posts_state_firstPublishedAt_id_idx" ON "blog_posts"("state", "firstPublishedAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "blog_posts_publishedCategoryId_state_idx" ON "blog_posts"("publishedCategoryId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "blog_revisions_postId_revisionNo_key" ON "blog_revisions"("postId", "revisionNo");

-- CreateIndex
CREATE INDEX "blog_revisions_primaryCategoryId_idx" ON "blog_revisions"("primaryCategoryId");

-- CreateIndex
CREATE INDEX "blog_revisions_authorProfileId_idx" ON "blog_revisions"("authorProfileId");

-- CreateIndex
CREATE INDEX "blog_revisions_coverAssetId_idx" ON "blog_revisions"("coverAssetId");

-- CreateIndex
CREATE UNIQUE INDEX "blog_assets_objectKey_key" ON "blog_assets"("objectKey");

-- CreateIndex
CREATE UNIQUE INDEX "blog_slugs_scope_slug_key" ON "blog_slugs"("scope", "slug");

-- CreateIndex
CREATE INDEX "blog_slugs_postId_idx" ON "blog_slugs"("postId");

-- CreateIndex
CREATE INDEX "blog_slugs_categoryId_idx" ON "blog_slugs"("categoryId");

-- AddForeignKey
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_workingRevisionId_fkey" FOREIGN KEY ("workingRevisionId") REFERENCES "blog_revisions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_publishedRevisionId_fkey" FOREIGN KEY ("publishedRevisionId") REFERENCES "blog_revisions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blog_posts" ADD CONSTRAINT "blog_posts_publishedCategoryId_fkey" FOREIGN KEY ("publishedCategoryId") REFERENCES "blog_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blog_revisions" ADD CONSTRAINT "blog_revisions_postId_fkey" FOREIGN KEY ("postId") REFERENCES "blog_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blog_revisions" ADD CONSTRAINT "blog_revisions_primaryCategoryId_fkey" FOREIGN KEY ("primaryCategoryId") REFERENCES "blog_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blog_revisions" ADD CONSTRAINT "blog_revisions_authorProfileId_fkey" FOREIGN KEY ("authorProfileId") REFERENCES "blog_author_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blog_revisions" ADD CONSTRAINT "blog_revisions_coverAssetId_fkey" FOREIGN KEY ("coverAssetId") REFERENCES "blog_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blog_author_profiles" ADD CONSTRAINT "blog_author_profiles_avatarAssetId_fkey" FOREIGN KEY ("avatarAssetId") REFERENCES "blog_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blog_slugs" ADD CONSTRAINT "blog_slugs_postId_fkey" FOREIGN KEY ("postId") REFERENCES "blog_posts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blog_slugs" ADD CONSTRAINT "blog_slugs_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "blog_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
