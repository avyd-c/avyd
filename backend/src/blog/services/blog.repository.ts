import { Injectable } from '@nestjs/common';
import type {
  BlogAssetState as PrismaBlogAssetState,
  BlogCategoryState as PrismaBlogCategoryState,
  BlogIndexingPolicy as PrismaBlogIndexingPolicy,
  BlogPostState as PrismaBlogPostState,
  BlogRevisionReviewState as PrismaBlogRevisionReviewState,
  BlogSlugKind as PrismaBlogSlugKind,
  BlogSlugScope as PrismaBlogSlugScope,
  Prisma,
} from '../../generated/prisma/client';
import { toUuidOrNull } from '../../common/utils/uuid';
import { PrismaService } from '../../prisma/prisma.service';

export type BlogSlugScopeName = 'article' | 'category';

/** Content of one revision, as the service builds it. */
export interface BlogRevisionData {
  title: string;
  excerpt: string;
  bodyMarkdown: string;
  seoTitle?: string | null;
  seoDescription?: string | null;
  indexingPolicy: string;
  noindexReason?: string | null;
  primaryCategoryId: string;
  authorProfileId: string;
  coverAssetId?: string | null;
  coverAlt?: string;
  reviewState?: string;
  createdBy: string;
}

/** The BlogPost columns a guarded version bump may move. */
export interface BlogPostPatch {
  state?: string;
  workingRevisionId?: string | null;
  publishedRevisionId?: string | null;
  publishedCategoryId?: string | null;
  publishedIndexingPolicy?: string | null;
  firstPublishedAt?: Date | null;
  lastPublicContentChangeAt?: Date | null;
  lastPublishIdempotencyKey?: string | null;
}

export interface BlogRevisionReviewPatch {
  reviewState?: string;
  approvedAt?: Date | null;
  approvedBy?: string | null;
}

export interface BlogCategoryData {
  name: string;
  description?: string;
}

export interface BlogCategoryPatch {
  name?: string;
  description?: string;
  state?: string;
}

export interface BlogAuthorData {
  displayName: string;
  bio?: string | null;
  avatarAssetId?: string | null;
}

export interface BlogAuthorPatch {
  displayName?: string;
  bio?: string | null;
  avatarAssetId?: string | null;
  isActive?: boolean;
}

export interface BlogAssetData {
  id?: string;
  objectKey: string;
  mime: string;
  byteSize: number;
  width: number;
  height: number;
  createdBy: string;
  state?: string;
}

export interface BlogSlugData {
  scope: BlogSlugScopeName;
  slug: string;
  kind: string;
  postId?: string | null;
  categoryId?: string | null;
}

/** Published-article counts per category, ready ones only (>= 3 posts). */
const READY_CATEGORY_MIN_POSTS = 3;

function revisionCreateData(
  data: BlogRevisionData,
  extra: { postId: string; revisionNo: number },
): Prisma.BlogRevisionUncheckedCreateInput {
  return {
    postId: extra.postId,
    revisionNo: extra.revisionNo,
    title: data.title,
    excerpt: data.excerpt,
    bodyMarkdown: data.bodyMarkdown,
    seoTitle: data.seoTitle ?? null,
    seoDescription: data.seoDescription ?? null,
    indexingPolicy: data.indexingPolicy as PrismaBlogIndexingPolicy,
    noindexReason: data.noindexReason ?? null,
    primaryCategoryId: data.primaryCategoryId,
    authorProfileId: data.authorProfileId,
    coverAssetId: data.coverAssetId ?? null,
    coverAlt: data.coverAlt ?? '',
    reviewState: (data.reviewState ?? 'draft') as PrismaBlogRevisionReviewState,
    createdBy: data.createdBy,
  };
}

/**
 * Pure Prisma access for the blog aggregate — throws no HTTP exceptions.
 * Every method accepts an optional transaction client so the service can
 * keep multi-write invariants (and their audit rows) atomic; without one
 * the global PrismaService answers.
 */
@Injectable()
export class BlogRepository {
  constructor(private readonly prisma: PrismaService) {}

  private db(tx?: Prisma.TransactionClient): Prisma.TransactionClient {
    return tx ?? (this.prisma as unknown as Prisma.TransactionClient);
  }

  // ------------------------------------------------------------ posts

  async findPostById(id: string, tx?: Prisma.TransactionClient) {
    const postId = toUuidOrNull(id);
    if (!postId) return null;
    return this.db(tx).blogPost.findUnique({ where: { id: postId } });
  }

  /** Post plus its working/published revisions and the revision index. */
  async findPostDetailRaw(id: string, tx?: Prisma.TransactionClient) {
    const postId = toUuidOrNull(id);
    if (!postId) return null;
    return this.db(tx).blogPost.findUnique({
      where: { id: postId },
      include: {
        workingRevision: true,
        publishedRevision: true,
        revisions: {
          orderBy: { revisionNo: 'desc' },
          select: {
            id: true,
            revisionNo: true,
            reviewState: true,
            title: true,
            createdAt: true,
            approvedAt: true,
            approvedBy: true,
          },
        },
        slugs: {
          where: { scope: 'article', kind: 'active' },
          select: { id: true, slug: true },
        },
      },
    });
  }

  /**
   * One transaction unit: post (draft) + revisionNo 1 + active slug +
   * working pointer. Version stays at the schema default 1.
   */
  async createPostWithRevisionAndSlug(
    tx: Prisma.TransactionClient,
    args: { createdBy: string; slug: string; revision: BlogRevisionData },
  ) {
    const db = this.db(tx);
    const post = await db.blogPost.create({
      data: { createdBy: args.createdBy, state: 'draft' },
    });
    const revision = await db.blogRevision.create({
      data: revisionCreateData(args.revision, {
        postId: post.id,
        revisionNo: 1,
      }),
    });
    await db.blogSlug.create({
      data: {
        scope: 'article',
        slug: args.slug,
        kind: 'active',
        postId: post.id,
      },
    });
    const updated = await db.blogPost.update({
      where: { id: post.id },
      // Unchecked input: sets the relation FK scalar directly.
      data: {
        workingRevisionId: revision.id,
      } as Prisma.BlogPostUncheckedUpdateInput,
    });
    return { post: updated, revision };
  }

  /**
   * Optimistic-lock write: bumps `version` by one only when it still
   * equals `expectedVersion`. Returns the matched count (0 = conflict).
   */
  async conditionalBumpVersion(
    tx: Prisma.TransactionClient | undefined,
    id: string,
    expectedVersion: number,
    patch: BlogPostPatch,
  ): Promise<number> {
    // Unchecked input so the patch can write relation FK scalars
    // (working/published revision, published category) directly.
    const data: Prisma.BlogPostUncheckedUpdateManyInput = {
      version: { increment: 1 },
    };
    if (patch.state !== undefined) {
      data.state = patch.state as PrismaBlogPostState;
    }
    if (patch.workingRevisionId !== undefined) {
      data.workingRevisionId = patch.workingRevisionId;
    }
    if (patch.publishedRevisionId !== undefined) {
      data.publishedRevisionId = patch.publishedRevisionId;
    }
    if (patch.publishedCategoryId !== undefined) {
      data.publishedCategoryId = patch.publishedCategoryId;
    }
    if (patch.publishedIndexingPolicy !== undefined) {
      data.publishedIndexingPolicy =
        patch.publishedIndexingPolicy as PrismaBlogIndexingPolicy | null;
    }
    if (patch.firstPublishedAt !== undefined) {
      data.firstPublishedAt = patch.firstPublishedAt;
    }
    if (patch.lastPublicContentChangeAt !== undefined) {
      data.lastPublicContentChangeAt = patch.lastPublicContentChangeAt;
    }
    if (patch.lastPublishIdempotencyKey !== undefined) {
      data.lastPublishIdempotencyKey = patch.lastPublishIdempotencyKey;
    }

    const result = await this.db(tx).blogPost.updateMany({
      where: { id, version: expectedVersion },
      data,
    });
    return result.count;
  }

  async listAdminPosts(filter: {
    search?: string;
    state?: string;
    skip: number;
    limit: number;
  }) {
    const where: Prisma.BlogPostWhereInput = {};
    if (filter.state) {
      where.state = filter.state as PrismaBlogPostState;
    }
    const search = filter.search?.trim();
    if (search) {
      // The title a human searches by lives on a revision — the working
      // one while drafting, the published one once live.
      where.OR = [
        {
          workingRevision: {
            title: { contains: search, mode: 'insensitive' },
          },
        },
        {
          publishedRevision: {
            title: { contains: search, mode: 'insensitive' },
          },
        },
      ];
    }

    const [posts, total] = await this.prisma.$transaction([
      this.prisma.blogPost.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: filter.skip,
        take: filter.limit,
        include: {
          workingRevision: {
            select: { id: true, title: true, revisionNo: true },
          },
          publishedRevision: {
            select: { id: true, title: true, revisionNo: true },
          },
          slugs: {
            where: { scope: 'article', kind: 'active' },
            select: { id: true, slug: true },
          },
          publishedCategory: { select: { id: true, name: true } },
        },
      }),
      this.prisma.blogPost.count({ where }),
    ]);

    return { posts, total };
  }

  // ------------------------------------------------------------ revisions

  async findRevisionById(id: string, tx?: Prisma.TransactionClient) {
    const revisionId = toUuidOrNull(id);
    if (!revisionId) return null;
    return this.db(tx).blogRevision.findUnique({
      where: { id: revisionId },
    });
  }

  async createRevision(
    postId: string,
    data: BlogRevisionData & { revisionNo: number },
    tx?: Prisma.TransactionClient,
  ) {
    return this.db(tx).blogRevision.create({
      data: revisionCreateData(data, { postId, revisionNo: data.revisionNo }),
    });
  }

  async latestRevisionNo(
    postId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    const row = await this.db(tx).blogRevision.aggregate({
      where: { postId },
      _max: { revisionNo: true },
    });
    return row._max.revisionNo ?? 0;
  }

  /**
   * Points `workingRevisionId` at a revision minted earlier in the same tx.
   * Separate from the conditional bump: bump-first serializes concurrent
   * writers on the post row, then the pointer move needs no version guard.
   */
  async pointWorkingRevision(
    tx: Prisma.TransactionClient,
    postId: string,
    revisionId: string,
  ) {
    return this.db(tx).blogPost.update({
      where: { id: postId },
      data: {
        workingRevisionId: revisionId,
      } as Prisma.BlogPostUncheckedUpdateInput,
    });
  }

  async updateRevisionReview(
    tx: Prisma.TransactionClient,
    revisionId: string,
    patch: BlogRevisionReviewPatch,
  ) {
    const data: Prisma.BlogRevisionUpdateInput = {};
    if (patch.reviewState !== undefined) {
      data.reviewState = patch.reviewState as PrismaBlogRevisionReviewState;
    }
    if (patch.approvedAt !== undefined) data.approvedAt = patch.approvedAt;
    if (patch.approvedBy !== undefined) data.approvedBy = patch.approvedBy;
    return this.db(tx).blogRevision.update({
      where: { id: revisionId },
      data,
    });
  }

  // ------------------------------------------------------------ slugs

  async findActiveSlug(
    scope: BlogSlugScopeName,
    slug: string,
    tx?: Prisma.TransactionClient,
  ) {
    return this.db(tx).blogSlug.findFirst({
      where: { scope: scope as PrismaBlogSlugScope, slug, kind: 'active' },
    });
  }

  async findSlug(
    scope: BlogSlugScopeName,
    slug: string,
    tx?: Prisma.TransactionClient,
  ) {
    return this.db(tx).blogSlug.findFirst({
      where: { scope: scope as PrismaBlogSlugScope, slug },
    });
  }

  async findActiveSlugForEntity(
    scope: BlogSlugScopeName,
    entityId: string,
    tx?: Prisma.TransactionClient,
  ) {
    return this.db(tx).blogSlug.findFirst({
      where: {
        scope: scope as PrismaBlogSlugScope,
        kind: 'active',
        ...(scope === 'article'
          ? { postId: entityId }
          : { categoryId: entityId }),
      },
    });
  }

  async createSlug(data: BlogSlugData, tx?: Prisma.TransactionClient) {
    return this.db(tx).blogSlug.create({
      data: {
        scope: data.scope as PrismaBlogSlugScope,
        slug: data.slug,
        kind: data.kind as PrismaBlogSlugKind,
        ...(data.postId ? { postId: data.postId } : {}),
        ...(data.categoryId ? { categoryId: data.categoryId } : {}),
      },
    });
  }

  async updateSlugKind(
    id: string,
    kind: string,
    tx?: Prisma.TransactionClient,
  ) {
    return this.db(tx).blogSlug.update({
      where: { id },
      data: { kind: kind as PrismaBlogSlugKind },
    });
  }

  // ------------------------------------------------------------ categories

  async findCategoryById(id: string, tx?: Prisma.TransactionClient) {
    const categoryId = toUuidOrNull(id);
    if (!categoryId) return null;
    return this.db(tx).blogCategory.findUnique({
      where: { id: categoryId },
    });
  }

  /** Category row plus its active slug, created together. */
  async createCategory(
    data: BlogCategoryData,
    slug: string,
    tx?: Prisma.TransactionClient,
  ) {
    const db = this.db(tx);
    const category = await db.blogCategory.create({
      data: { name: data.name, description: data.description ?? '' },
    });
    await db.blogSlug.create({
      data: {
        scope: 'category',
        slug,
        kind: 'active',
        categoryId: category.id,
      },
    });
    return category;
  }

  async updateCategory(
    id: string,
    patch: BlogCategoryPatch,
    tx?: Prisma.TransactionClient,
  ) {
    const data: Prisma.BlogCategoryUpdateInput = {};
    if (patch.name !== undefined) data.name = patch.name;
    if (patch.description !== undefined) data.description = patch.description;
    if (patch.state !== undefined) {
      data.state = patch.state as PrismaBlogCategoryState;
    }
    return this.db(tx).blogCategory.update({ where: { id }, data });
  }

  async listAllCategories(tx?: Prisma.TransactionClient) {
    return this.db(tx).blogCategory.findMany({
      orderBy: { name: 'asc' },
      include: {
        slugs: {
          where: { scope: 'category', kind: 'active' },
          select: { id: true, slug: true },
        },
      },
    });
  }

  /** Published-post counts grouped by the denormalised category pointer. */
  private async publishedCountsByCategory(): Promise<Map<string, number>> {
    const rows = await this.prisma.blogPost.groupBy({
      by: ['publishedCategoryId'],
      where: { state: 'published', publishedCategoryId: { not: null } },
      _count: { _all: true },
    });
    const counts = new Map<string, number>();
    for (const row of rows) {
      if (row.publishedCategoryId) {
        counts.set(row.publishedCategoryId, row._count._all);
      }
    }
    return counts;
  }

  /** Categories (state=published) carrying at least three published posts. */
  async findReadyCategoryIds(): Promise<string[]> {
    const counts = await this.publishedCountsByCategory();
    const readyIds = [...counts.entries()]
      .filter(([, count]) => count >= READY_CATEGORY_MIN_POSTS)
      .map(([id]) => id);
    if (readyIds.length === 0) return [];
    const categories = await this.prisma.blogCategory.findMany({
      where: { id: { in: readyIds }, state: 'published' },
      select: { id: true },
    });
    return categories.map((category) => category.id);
  }

  /** Ready categories with their published count, slug-bearing. */
  async listCategoriesWithCounts() {
    const counts = await this.publishedCountsByCategory();
    const readyIds = [...counts.entries()]
      .filter(([, count]) => count >= READY_CATEGORY_MIN_POSTS)
      .map(([id]) => id);
    if (readyIds.length === 0) return [];
    const categories = await this.prisma.blogCategory.findMany({
      where: { id: { in: readyIds }, state: 'published' },
      include: {
        slugs: {
          where: { scope: 'category', kind: 'active' },
          select: { id: true, slug: true },
        },
      },
    });
    return categories.map((category) => ({
      ...category,
      articleCount: counts.get(category.id) ?? 0,
    }));
  }

  async countPublishedByCategory(categoryId: string): Promise<number> {
    return this.prisma.blogPost.count({
      where: { publishedCategoryId: categoryId, state: 'published' },
    });
  }

  // ------------------------------------------------------------ authors

  async findAuthorById(id: string, tx?: Prisma.TransactionClient) {
    const authorId = toUuidOrNull(id);
    if (!authorId) return null;
    return this.db(tx).blogAuthorProfile.findUnique({
      where: { id: authorId },
    });
  }

  async createAuthor(data: BlogAuthorData, tx?: Prisma.TransactionClient) {
    return this.db(tx).blogAuthorProfile.create({
      data: {
        displayName: data.displayName,
        bio: data.bio ?? null,
        avatarAssetId: data.avatarAssetId ?? null,
      },
    });
  }

  async updateAuthor(
    id: string,
    patch: BlogAuthorPatch,
    tx?: Prisma.TransactionClient,
  ) {
    const data: Prisma.BlogAuthorProfileUncheckedUpdateInput = {};
    if (patch.displayName !== undefined) data.displayName = patch.displayName;
    if (patch.bio !== undefined) data.bio = patch.bio;
    if (patch.avatarAssetId !== undefined) {
      data.avatarAssetId = patch.avatarAssetId;
    }
    if (patch.isActive !== undefined) data.isActive = patch.isActive;
    return this.db(tx).blogAuthorProfile.update({ where: { id }, data });
  }

  async listAuthors(tx?: Prisma.TransactionClient) {
    return this.db(tx).blogAuthorProfile.findMany({
      orderBy: { displayName: 'asc' },
    });
  }

  /** True when some currently-published revision carries this author. */
  async authorUsedInPublishedRevision(authorId: string): Promise<boolean> {
    const posts = await this.prisma.blogPost.findMany({
      where: { state: 'published' },
      select: {
        publishedRevision: { select: { authorProfileId: true } },
      },
    });
    return posts.some(
      (post) => post.publishedRevision?.authorProfileId === authorId,
    );
  }

  // ------------------------------------------------------------ public reads

  private publicPostInclude(): Prisma.BlogPostInclude {
    return {
      publishedRevision: {
        include: {
          coverAsset: { select: { id: true, width: true, height: true } },
          authorProfile: { select: { displayName: true, bio: true } },
        },
      },
      slugs: {
        where: { scope: 'article', kind: 'active' },
        select: { slug: true },
      },
      publishedCategory: {
        include: {
          slugs: {
            where: { scope: 'category', kind: 'active' },
            select: { slug: true },
          },
        },
      },
    };
  }

  private publicOrderBy(): Prisma.BlogPostOrderByWithRelationInput[] {
    return [{ firstPublishedAt: 'desc' }, { id: 'desc' }];
  }

  async findPublicList(skip: number, take: number) {
    return this.prisma.blogPost.findMany({
      where: { state: 'published' },
      orderBy: this.publicOrderBy(),
      skip,
      take,
      include: this.publicPostInclude(),
    });
  }

  async findPublicListByCategory(
    categoryId: string,
    skip: number,
    take: number,
  ) {
    return this.prisma.blogPost.findMany({
      where: { state: 'published', publishedCategoryId: categoryId },
      orderBy: this.publicOrderBy(),
      skip,
      take,
      include: this.publicPostInclude(),
    });
  }

  /** Up to `take` other published posts in the same published category. */
  async findRelatedPublished(
    categoryId: string,
    excludePostId: string,
    take: number,
  ) {
    return this.prisma.blogPost.findMany({
      where: {
        state: 'published',
        publishedCategoryId: categoryId,
        id: { not: excludePostId },
      },
      orderBy: this.publicOrderBy(),
      take,
      include: this.publicPostInclude(),
    });
  }

  /**
   * Slug row (any kind) plus its post with the public relations. A history
   * slug resolves to the same post; the service decides redirect vs 404.
   */
  async findPublicBySlug(slug: string) {
    const slugRow = await this.prisma.blogSlug.findFirst({
      where: { scope: 'article', slug },
    });
    if (!slugRow) return null;
    const post = slugRow.postId
      ? await this.prisma.blogPost.findUnique({
          where: { id: slugRow.postId },
          include: this.publicPostInclude(),
        })
      : null;
    return { slugRow, post };
  }

  async findCategoryBySlug(slug: string) {
    const slugRow = await this.prisma.blogSlug.findFirst({
      where: { scope: 'category', slug },
    });
    if (!slugRow) return null;
    const category = slugRow.categoryId
      ? await this.prisma.blogCategory.findUnique({
          where: { id: slugRow.categoryId },
          include: {
            slugs: {
              where: { scope: 'category', kind: 'active' },
              select: { slug: true },
            },
          },
        })
      : null;
    return { slugRow, category };
  }

  async countPublicArticles(): Promise<number> {
    return this.prisma.blogPost.count({ where: { state: 'published' } });
  }

  // ------------------------------------------------------------ sitemap

  async countSitemapArticles(): Promise<number> {
    return this.prisma.blogPost.count({
      where: { state: 'published', publishedIndexingPolicy: 'index' },
    });
  }

  async listSitemapArticles(skip: number, take: number) {
    return this.prisma.blogPost.findMany({
      where: { state: 'published', publishedIndexingPolicy: 'index' },
      orderBy: this.publicOrderBy(),
      skip,
      take,
      include: {
        slugs: {
          where: { scope: 'article', kind: 'active' },
          select: { slug: true },
        },
      },
    });
  }

  async countSitemapCategories(): Promise<number> {
    return (await this.listCategoriesWithCounts()).length;
  }

  /**
   * Ready categories ordered by slug. The slug lives on the slug table, so
   * ordering happens here over the (small) ready set, then sliced.
   */
  async listSitemapCategories(skip: number, take: number) {
    const categories = await this.listCategoriesWithCounts();
    const withSlug = categories
      .map((category) => ({
        category,
        slug: category.slugs[0]?.slug ?? '',
      }))
      .filter((entry) => entry.slug !== '')
      .sort((a, b) => a.slug.localeCompare(b.slug));
    return withSlug.slice(skip, skip + take).map((entry) => entry.category);
  }

  // ------------------------------------------------------------ assets

  async findAssetById(id: string, tx?: Prisma.TransactionClient) {
    const assetId = toUuidOrNull(id);
    if (!assetId) return null;
    return this.db(tx).blogAsset.findUnique({ where: { id: assetId } });
  }

  async createAsset(data: BlogAssetData, tx?: Prisma.TransactionClient) {
    return this.db(tx).blogAsset.create({
      data: {
        ...(data.id ? { id: data.id } : {}),
        state: (data.state ?? 'staged') as PrismaBlogAssetState,
        objectKey: data.objectKey,
        mime: data.mime,
        byteSize: data.byteSize,
        width: data.width,
        height: data.height,
        createdBy: data.createdBy,
      },
    });
  }

  async markAssetActive(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<void> {
    await this.db(tx).blogAsset.update({
      where: { id },
      data: { state: 'active' },
    });
  }

  /**
   * Public reference check: the asset is a cover of a currently published
   * revision, or its `/blog-media/<id>` URL appears in a currently
   * published body. Staged-only assets are never public.
   */
  async isAssetPubliclyReferenced(assetId: string): Promise<boolean> {
    const marker = `/blog-media/${assetId}`;
    const posts = await this.prisma.blogPost.findMany({
      where: { state: 'published' },
      select: {
        publishedRevision: {
          select: { coverAssetId: true, bodyMarkdown: true },
        },
      },
    });
    return posts.some(
      (post) =>
        post.publishedRevision !== null &&
        (post.publishedRevision.coverAssetId === assetId ||
          post.publishedRevision.bodyMarkdown.includes(marker)),
    );
  }

  /** The ids (de-duplicated, order kept) that have no BlogAsset row. */
  async findPublishedAssetsMissing(ids: string[]): Promise<string[]> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return [];
    const found = await this.prisma.blogAsset.findMany({
      where: { id: { in: unique } },
      select: { id: true },
    });
    const foundIds = new Set(found.map((row) => row.id));
    return unique.filter((id) => !foundIds.has(id));
  }
}
