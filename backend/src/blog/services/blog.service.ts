import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUuid } from '../../common/utils/uuid';
import { isUniqueViolation } from '../../common/prisma/prisma-errors';
import { AuditService } from '../../audit/services/audit.service';
import { PrismaService } from '../../prisma/prisma.service';
import { isValidBlogSlug } from '../blog-slug';
import {
  extractBlogMediaAssetIds,
  validateBlogMarkdown,
} from '../blog-markdown';
import { BlogMediaService } from './blog-media.service';
import { BlogRepository, BlogRevisionData } from './blog.repository';
import type { CreateArticleDto } from '../dto/create-article.dto';
import type { UpdateArticleDto } from '../dto/update-article.dto';
import type { ArticleActionDto } from '../dto/article-action.dto';
import type { PublishArticleDto } from '../dto/publish-article.dto';
import type { UnpublishArticleDto } from '../dto/unpublish-article.dto';
import type { ChangeSlugDto } from '../dto/change-slug.dto';
import type { RestoreArticleDto } from '../dto/restore-article.dto';
import type { CreateCategoryDto } from '../dto/create-category.dto';
import type { UpdateCategoryDto } from '../dto/update-category.dto';
import type { ChangeCategorySlugDto } from '../dto/change-category-slug.dto';
import type { CreateAuthorDto } from '../dto/create-author.dto';
import type { UpdateAuthorDto } from '../dto/update-author.dto';

const PUBLIC_PAGE_SIZE = 12;
const CATEGORY_READY_MIN_POSTS = 3;

/** A stored revision row, as far as the mappers read it. */
interface RevisionRow {
  id: string;
  postId: string;
  revisionNo: number;
  title: string;
  excerpt: string;
  bodyMarkdown: string;
  contentSchemaVersion: number;
  seoTitle: string | null;
  seoDescription: string | null;
  indexingPolicy: string;
  noindexReason: string | null;
  primaryCategoryId: string;
  authorProfileId: string;
  coverAssetId: string | null;
  coverAlt: string;
  reviewState: string;
  approvedAt: Date | string | null;
  approvedBy: string | null;
  createdBy: string;
  createdAt: Date | string;
}

/** The published revision as the public reads include it. */
interface PublicRevisionRow extends RevisionRow {
  coverAsset: { id: string; width: number; height: number } | null;
  authorProfile: { displayName: string; bio: string | null };
}

interface PublicPostRow {
  id: string;
  state: string;
  publishedRevisionId: string | null;
  publishedCategoryId: string | null;
  firstPublishedAt: Date | string | null;
  lastPublicContentChangeAt: Date | string | null;
  publishedRevision: PublicRevisionRow | null;
  slugs: { slug: string }[];
  publishedCategory: {
    id: string;
    name: string;
    slugs: { slug: string }[];
  } | null;
}

export interface BlogPublicCard {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  cover: {
    assetId: string;
    url: string;
    width: number | null;
    height: number | null;
    alt: string;
  } | null;
  category: { slug: string | null; name: string } | null;
  authorDisplayName: string;
  firstPublishedAt: string | null;
  lastPublicContentChangeAt: string | null;
}

function iso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return new Date(value).toISOString();
}

/** The fields whose change moves `lastPublicContentChangeAt`. */
const PUBLIC_CONTENT_FIELDS = [
  'title',
  'excerpt',
  'bodyMarkdown',
  'seoTitle',
  'seoDescription',
  'indexingPolicy',
  'noindexReason',
  'primaryCategoryId',
  'authorProfileId',
  'coverAssetId',
  'coverAlt',
] as const;

function publicContentDiffers(a: RevisionRow, b: RevisionRow): boolean {
  return PUBLIC_CONTENT_FIELDS.some((field) => a[field] !== b[field]);
}

/**
 * Blog editorial service. Public reads serve only the published revision
 * behind the denormalised pointers; admin writes never mutate a revision —
 * an update mints a new draft revision and moves the working pointer
 * under an optimistic-lock version bump, so a conflict discards the whole
 * transaction, new revision included.
 */
@Injectable()
export class BlogService {
  constructor(
    private readonly blogRepo: BlogRepository,
    private readonly media: BlogMediaService,
    private readonly audit: AuditService,
    private readonly prisma: PrismaService,
  ) {}

  // ------------------------------------------------------------- guards

  private assertPublicEnabled(): void {
    if (process.env.BLOG_PUBLIC_ENABLED === 'false') {
      throw new NotFoundException('blog.public_disabled');
    }
  }

  /**
   * Publisher authority: when `BLOG_PUBLISHER_USER_IDS` is set, only those
   * platform users may approve/publish/unpublish/change slugs (and flip a
   * published category/author). Unset means any platform admin (the
   * controller guard is already admin-only).
   */
  private assertPublisher(userId: string): void {
    const raw = process.env.BLOG_PUBLISHER_USER_IDS ?? '';
    const publishers = raw
      .split(',')
      .map((id) => id.trim())
      .filter((id) => id.length > 0);
    if (publishers.length > 0 && !publishers.includes(userId)) {
      throw new ForbiddenException('blog.publisher_required');
    }
  }

  /**
   * Check-then-create races on the slug table (unique per scope+slug) surface
   * as P2002 from inside the tx; the contract answer is the domain 409, never
   * a raw 500. The tx has already rolled back by the time this runs.
   */
  private async runSlugTx<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException('blog.slug_taken');
      }
      throw err;
    }
  }

  /**
   * Same safety net for revision minting: even with bump-first ordering, a
   * unique collision on (postId, revisionNo) must read as a version conflict
   * the editor can recover from, not a 500.
   */
  private async runVersionTx<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException('blog.version_conflict');
      }
      throw err;
    }
  }

  private assertMarkdownSafe(body: string): void {
    if (validateBlogMarkdown(body) !== null) {
      throw new BadRequestException('blog.content_unsafe');
    }
  }

  /**
   * The noindex rule, shared by create/update: `noindex` needs a reason,
   * `index` never carries one.
   */
  private normalizeIndexing(
    policy: string | undefined,
    reason: string | null | undefined,
  ): { indexingPolicy: string; noindexReason: string | null } {
    const indexingPolicy = policy ?? 'index';
    if (indexingPolicy === 'noindex') {
      const trimmed = reason?.trim() ?? '';
      if (trimmed === '') {
        throw new BadRequestException('blog.noindex_reason_required');
      }
      return { indexingPolicy, noindexReason: trimmed };
    }
    return { indexingPolicy: 'index', noindexReason: null };
  }

  /** Category/author/cover/body-media references must all resolve. */
  private async assertReferencesExist(fields: {
    primaryCategoryId: string;
    authorProfileId: string;
    coverAssetId?: string | null;
    bodyMarkdown: string;
  }): Promise<void> {
    const category = await this.blogRepo.findCategoryById(
      fields.primaryCategoryId,
    );
    if (!category) {
      throw new NotFoundException('blog.category_not_found');
    }
    const author = await this.blogRepo.findAuthorById(fields.authorProfileId);
    if (!author) {
      throw new NotFoundException('blog.author_not_found');
    }
    if (fields.coverAssetId) {
      const cover = await this.blogRepo.findAssetById(fields.coverAssetId);
      if (!cover) {
        throw new NotFoundException('blog.asset_not_found');
      }
    }
    const missing = await this.blogRepo.findPublishedAssetsMissing(
      extractBlogMediaAssetIds(fields.bodyMarkdown),
    );
    if (missing.length > 0) {
      throw new ConflictException('blog.asset_missing');
    }
  }

  private async requirePost(id: string) {
    const post = await this.blogRepo.findPostById(id);
    if (!post) {
      throw new NotFoundException('blog.post_not_found');
    }
    return post;
  }

  private async requireRevisionForPost(postId: string, revisionId: string) {
    const revision = await this.blogRepo.findRevisionById(revisionId);
    if (!revision || revision.postId !== postId) {
      throw new NotFoundException('blog.revision_not_found');
    }
    return revision as unknown as RevisionRow;
  }

  // ------------------------------------------------------------- public

  async listPublicArticles(page: number) {
    this.assertPublicEnabled();
    const total = await this.blogRepo.countPublicArticles();
    if (page > 1 && (page - 1) * PUBLIC_PAGE_SIZE >= total) {
      throw new NotFoundException('blog.page_not_found');
    }
    const skip = (page - 1) * PUBLIC_PAGE_SIZE;
    const [rows, readyIds] = await Promise.all([
      this.blogRepo.findPublicList(skip, PUBLIC_PAGE_SIZE),
      this.blogRepo.findReadyCategoryIds(),
    ]);
    const ready = new Set(readyIds);
    return {
      items: (rows as unknown as PublicPostRow[]).map((row) =>
        this.toPublicCard(row, ready),
      ),
      total,
      page,
      pageSize: PUBLIC_PAGE_SIZE,
    };
  }

  async getPublicArticle(slug: string) {
    this.assertPublicEnabled();
    if (!isValidBlogSlug(slug)) {
      throw new NotFoundException('blog.post_not_found');
    }
    const found = await this.blogRepo.findPublicBySlug(slug);
    if (!found || !found.slugRow) {
      throw new NotFoundException('blog.post_not_found');
    }
    const post = found.post as unknown as PublicPostRow | null;

    if (found.slugRow.kind === 'history') {
      if (!post || post.state !== 'published') {
        throw new NotFoundException('blog.post_not_found');
      }
      const active = await this.blogRepo.findActiveSlugForEntity(
        'article',
        post.id,
      );
      if (!active) {
        throw new NotFoundException('blog.post_not_found');
      }
      return {
        kind: 'redirect' as const,
        target: { type: 'article' as const, slug: active.slug },
      };
    }

    if (!post || post.state !== 'published' || !post.publishedRevision) {
      throw new NotFoundException('blog.post_not_found');
    }

    const ready = new Set(await this.blogRepo.findReadyCategoryIds());
    const revision = post.publishedRevision;
    const relatedRows = post.publishedCategoryId
      ? ((await this.blogRepo.findRelatedPublished(
          post.publishedCategoryId,
          post.id,
          3,
        )) as unknown as PublicPostRow[])
      : [];

    return {
      kind: 'article' as const,
      article: {
        ...this.toPublicCard(post, ready),
        bodyMarkdown: revision.bodyMarkdown,
        seoTitle: revision.seoTitle,
        seoDescription: revision.seoDescription,
        indexingPolicy: revision.indexingPolicy,
        author: {
          displayName: revision.authorProfile.displayName,
          bio: revision.authorProfile.bio,
        },
        related: relatedRows.map((row) => this.toPublicCard(row, ready)),
      },
    };
  }

  async listPublicCategories() {
    this.assertPublicEnabled();
    const rows = await this.blogRepo.listCategoriesWithCounts();
    return rows
      .map((row) => ({
        id: row.id,
        slug: row.slugs[0]?.slug ?? '',
        name: row.name,
        description: row.description,
        articleCount: row.articleCount,
      }))
      .filter((category) => category.slug !== '');
  }

  async getPublicCategory(slug: string, page: number) {
    this.assertPublicEnabled();
    if (!isValidBlogSlug(slug)) {
      throw new NotFoundException('blog.category_not_found');
    }
    const found = await this.blogRepo.findCategoryBySlug(slug);
    if (!found || !found.slugRow || !found.category) {
      throw new NotFoundException('blog.category_not_found');
    }
    const category = found.category;

    if (found.slugRow.kind === 'history') {
      if (category.state !== 'published') {
        throw new NotFoundException('blog.category_not_found');
      }
      const active = await this.blogRepo.findActiveSlugForEntity(
        'category',
        category.id,
      );
      if (!active) {
        throw new NotFoundException('blog.category_not_found');
      }
      return {
        kind: 'redirect' as const,
        target: { type: 'category' as const, slug: active.slug },
      };
    }

    if (category.state !== 'published') {
      throw new NotFoundException('blog.category_not_found');
    }

    const articleCount = await this.blogRepo.countPublishedByCategory(
      category.id,
    );
    if (page > 1 && (page - 1) * PUBLIC_PAGE_SIZE >= articleCount) {
      throw new NotFoundException('blog.page_not_found');
    }
    const skip = (page - 1) * PUBLIC_PAGE_SIZE;
    const [rows, readyIds] = await Promise.all([
      this.blogRepo.findPublicListByCategory(
        category.id,
        skip,
        PUBLIC_PAGE_SIZE,
      ),
      this.blogRepo.findReadyCategoryIds(),
    ]);
    const ready = new Set(readyIds);

    return {
      kind: 'ok' as const,
      category: {
        slug: category.slugs[0]?.slug ?? slug,
        name: category.name,
        description: category.description,
        indexable: articleCount >= CATEGORY_READY_MIN_POSTS,
        articleCount,
      },
      articles: (rows as unknown as PublicPostRow[]).map((row) =>
        this.toPublicCard(row, ready),
      ),
      pagination: {
        page,
        pageSize: PUBLIC_PAGE_SIZE,
        total: articleCount,
        totalPages:
          articleCount === 0 ? 0 : Math.ceil(articleCount / PUBLIC_PAGE_SIZE),
      },
    };
  }

  async getPublicSitemap(page: number, pageSize: number) {
    this.assertPublicEnabled();
    const [articleTotal, categoryTotal] = await Promise.all([
      this.blogRepo.countSitemapArticles(),
      this.blogRepo.countSitemapCategories(),
    ]);
    const total = articleTotal + categoryTotal;
    const offset = (page - 1) * pageSize;

    const items: { path: string; lastmod: string | null }[] = [];

    if (offset < articleTotal) {
      const take = Math.min(pageSize, articleTotal - offset);
      const articles = await this.blogRepo.listSitemapArticles(offset, take);
      for (const row of articles as unknown as {
        firstPublishedAt: Date | string | null;
        lastPublicContentChangeAt: Date | string | null;
        slugs: { slug: string }[];
      }[]) {
        const slug = row.slugs[0]?.slug;
        if (!slug) continue;
        items.push({
          path: `/blog/articles/${slug}`,
          lastmod: iso(row.lastPublicContentChangeAt ?? row.firstPublishedAt),
        });
      }
    }

    const categoryOffset = Math.max(0, offset - articleTotal);
    const categoryTake = pageSize - items.length;
    if (categoryTake > 0 && categoryOffset < categoryTotal) {
      const categories = await this.blogRepo.listSitemapCategories(
        categoryOffset,
        categoryTake,
      );
      for (const row of categories as unknown as {
        updatedAt: Date | string;
        slugs: { slug: string }[];
      }[]) {
        const slug = row.slugs[0]?.slug;
        if (!slug) continue;
        items.push({
          path: `/blog/category/${slug}`,
          lastmod: iso(row.updatedAt),
        });
      }
    }

    return { items, total, page, pageSize };
  }

  async getPublicAsset(assetId: string) {
    this.assertPublicEnabled();
    if (!isUuid(assetId)) {
      throw new NotFoundException('blog.asset_not_found');
    }
    const asset = await this.blogRepo.findAssetById(assetId);
    if (!asset) {
      throw new NotFoundException('blog.asset_not_found');
    }
    const referenced = await this.blogRepo.isAssetPubliclyReferenced(assetId);
    if (!referenced) {
      throw new NotFoundException('blog.asset_not_found');
    }
    return { objectKey: asset.objectKey, mime: asset.mime };
  }

  private toPublicCard(row: PublicPostRow, ready: Set<string>): BlogPublicCard {
    const revision = row.publishedRevision;
    const readyCategory =
      row.publishedCategoryId !== null &&
      ready.has(row.publishedCategoryId) &&
      row.publishedCategory !== null
        ? {
            slug: row.publishedCategory.slugs[0]?.slug ?? null,
            name: row.publishedCategory.name,
          }
        : null;
    return {
      id: row.id,
      slug: row.slugs[0]?.slug ?? '',
      title: revision?.title ?? '',
      excerpt: revision?.excerpt ?? '',
      cover:
        revision?.coverAssetId != null
          ? {
              assetId: revision.coverAssetId,
              url: `/blog-media/${revision.coverAssetId}`,
              width: revision.coverAsset?.width ?? null,
              height: revision.coverAsset?.height ?? null,
              alt: revision.coverAlt ?? '',
            }
          : null,
      category: readyCategory,
      authorDisplayName: revision?.authorProfile?.displayName ?? '',
      firstPublishedAt: iso(row.firstPublishedAt),
      lastPublicContentChangeAt: iso(row.lastPublicContentChangeAt),
    };
  }

  // ------------------------------------------------------------- admin reads

  async getAdminList(query: {
    page?: number;
    pageSize?: number;
    search?: string;
    state?: string;
  }) {
    const page = query.page ?? 1;
    const pageSize = Math.min(query.pageSize ?? 20, 50);
    const skip = (page - 1) * pageSize;
    const { posts, total } = await this.blogRepo.listAdminPosts({
      search: query.search,
      state: query.state,
      skip,
      limit: pageSize,
    });
    const items = (
      posts as unknown as {
        id: string;
        state: string;
        version: number;
        firstPublishedAt: Date | string | null;
        lastPublicContentChangeAt: Date | string | null;
        updatedAt: Date | string;
        publishedCategoryId: string | null;
        workingRevision: {
          id: string;
          title: string;
          revisionNo: number;
        } | null;
        publishedRevision: {
          id: string;
          title: string;
          revisionNo: number;
        } | null;
        slugs: { slug: string }[];
        publishedCategory: { id: string; name: string } | null;
      }[]
    ).map((row) => ({
      id: row.id,
      slug: row.slugs[0]?.slug ?? null,
      title: row.workingRevision?.title ?? row.publishedRevision?.title ?? '',
      hasWorkingChanges: row.workingRevision?.id !== row.publishedRevision?.id,
      workingRevisionNo: row.workingRevision?.revisionNo ?? null,
      publishedRevisionNo: row.publishedRevision?.revisionNo ?? null,
      state: row.state,
      version: row.version,
      publishedCategory: row.publishedCategory,
      firstPublishedAt: iso(row.firstPublishedAt),
      lastPublicContentChangeAt: iso(row.lastPublicContentChangeAt),
      updatedAt: iso(row.updatedAt),
    }));
    return { items, total, page, pageSize };
  }

  async getAdminDetail(id: string) {
    const detail = await this.blogRepo.findPostDetailRaw(id);
    if (!detail) {
      throw new NotFoundException('blog.post_not_found');
    }
    const row = detail as unknown as {
      id: string;
      state: string;
      version: number;
      workingRevisionId: string | null;
      publishedRevisionId: string | null;
      firstPublishedAt: Date | string | null;
      lastPublicContentChangeAt: Date | string | null;
      workingRevision: RevisionRow | null;
      publishedRevision: RevisionRow | null;
      revisions: {
        id: string;
        revisionNo: number;
        reviewState: string;
        title: string;
        createdAt: Date | string;
        approvedAt: Date | string | null;
        approvedBy: string | null;
      }[];
      slugs: { id: string; slug: string }[];
    };
    return {
      id: row.id,
      slug: row.slugs[0]?.slug ?? null,
      state: row.state,
      version: row.version,
      firstPublishedAt: iso(row.firstPublishedAt),
      lastPublicContentChangeAt: iso(row.lastPublicContentChangeAt),
      workingRevision: row.workingRevision
        ? this.toRevisionResponse(row.workingRevision)
        : null,
      publishedRevision: row.publishedRevision
        ? this.toRevisionResponse(row.publishedRevision)
        : null,
      revisions: row.revisions.map((rev) => ({
        id: rev.id,
        revisionNo: rev.revisionNo,
        reviewState: rev.reviewState,
        title: rev.title,
        createdAt: iso(rev.createdAt),
        approvedAt: iso(rev.approvedAt),
        approvedBy: rev.approvedBy,
      })),
      workingIsPublished:
        row.workingRevisionId !== null &&
        row.workingRevisionId === row.publishedRevisionId,
    };
  }

  private toRevisionResponse(revision: RevisionRow) {
    return {
      id: revision.id,
      postId: revision.postId,
      revisionNo: revision.revisionNo,
      title: revision.title,
      excerpt: revision.excerpt,
      bodyMarkdown: revision.bodyMarkdown,
      contentSchemaVersion: revision.contentSchemaVersion,
      seoTitle: revision.seoTitle,
      seoDescription: revision.seoDescription,
      indexingPolicy: revision.indexingPolicy,
      noindexReason: revision.noindexReason,
      primaryCategoryId: revision.primaryCategoryId,
      authorProfileId: revision.authorProfileId,
      coverAssetId: revision.coverAssetId,
      coverAlt: revision.coverAlt,
      reviewState: revision.reviewState,
      approvedAt: iso(revision.approvedAt),
      approvedBy: revision.approvedBy,
      createdBy: revision.createdBy,
      createdAt: iso(revision.createdAt),
    };
  }

  // ------------------------------------------------------------- admin articles

  async createArticle(actorId: string, dto: CreateArticleDto) {
    this.assertMarkdownSafe(dto.bodyMarkdown);
    if (!isValidBlogSlug(dto.slug)) {
      throw new BadRequestException('blog.slug_invalid');
    }
    const existing = await this.blogRepo.findSlug('article', dto.slug);
    if (existing) {
      throw new ConflictException('blog.slug_taken');
    }
    await this.assertReferencesExist({
      primaryCategoryId: dto.primaryCategoryId,
      authorProfileId: dto.authorProfileId,
      coverAssetId: dto.coverAssetId ?? null,
      bodyMarkdown: dto.bodyMarkdown,
    });
    const { indexingPolicy, noindexReason } = this.normalizeIndexing(
      dto.indexingPolicy,
      dto.noindexReason,
    );

    const revision: BlogRevisionData = {
      title: dto.title,
      excerpt: dto.excerpt,
      bodyMarkdown: dto.bodyMarkdown,
      seoTitle: dto.seoTitle ?? null,
      seoDescription: dto.seoDescription ?? null,
      indexingPolicy,
      noindexReason,
      primaryCategoryId: dto.primaryCategoryId,
      authorProfileId: dto.authorProfileId,
      coverAssetId: dto.coverAssetId ?? null,
      coverAlt: dto.coverAlt ?? '',
      reviewState: 'draft',
      createdBy: actorId,
    };

    const created = await this.runSlugTx(() =>
      this.prisma.$transaction(async (tx) =>
        this.blogRepo.createPostWithRevisionAndSlug(tx, {
          createdBy: actorId,
          slug: dto.slug,
          revision,
        }),
      ),
    );
    return {
      id: created.post.id,
      slug: dto.slug,
      version: 1,
      workingRevisionId: created.revision.id,
    };
  }

  async updateArticle(actorId: string, id: string, dto: UpdateArticleDto) {
    const existingPost = await this.requirePost(id);
    const baseId =
      existingPost.workingRevisionId ?? existingPost.publishedRevisionId;
    const base = baseId
      ? ((await this.blogRepo.findRevisionById(
          baseId,
        )) as unknown as RevisionRow | null)
      : null;
    if (!base) {
      throw new NotFoundException('blog.revision_not_found');
    }

    const merged: BlogRevisionData = {
      title: dto.title ?? base.title,
      excerpt: dto.excerpt ?? base.excerpt,
      bodyMarkdown: dto.bodyMarkdown ?? base.bodyMarkdown,
      seoTitle: dto.seoTitle !== undefined ? dto.seoTitle : base.seoTitle,
      seoDescription:
        dto.seoDescription !== undefined
          ? dto.seoDescription
          : base.seoDescription,
      indexingPolicy: dto.indexingPolicy ?? base.indexingPolicy,
      noindexReason:
        dto.noindexReason !== undefined
          ? dto.noindexReason
          : base.noindexReason,
      primaryCategoryId: dto.primaryCategoryId ?? base.primaryCategoryId,
      authorProfileId: dto.authorProfileId ?? base.authorProfileId,
      coverAssetId:
        dto.coverAssetId !== undefined ? dto.coverAssetId : base.coverAssetId,
      coverAlt: dto.coverAlt ?? base.coverAlt,
      reviewState: 'draft',
      createdBy: actorId,
    };

    this.assertMarkdownSafe(merged.bodyMarkdown);
    await this.assertReferencesExist({
      primaryCategoryId: merged.primaryCategoryId,
      authorProfileId: merged.authorProfileId,
      coverAssetId: merged.coverAssetId ?? null,
      bodyMarkdown: merged.bodyMarkdown,
    });
    const { indexingPolicy, noindexReason } = this.normalizeIndexing(
      merged.indexingPolicy,
      merged.noindexReason,
    );
    merged.indexingPolicy = indexingPolicy;
    merged.noindexReason = noindexReason;

    // Bump FIRST: the conditional version update serializes concurrent
    // writers on the post row. Minting the revision before the bump let two
    // same-version saves read the same max revisionNo and collide on the
    // (postId, revisionNo) unique index as a raw P2002.
    return this.runVersionTx(() =>
      this.prisma.$transaction(async (tx) => {
        const count = await this.blogRepo.conditionalBumpVersion(
          tx,
          id,
          dto.expectedVersion,
          {},
        );
        if (count === 0) {
          throw new ConflictException('blog.version_conflict');
        }
        const latest = await this.blogRepo.latestRevisionNo(id, tx);
        const created = await this.blogRepo.createRevision(
          id,
          { ...merged, revisionNo: latest + 1 },
          tx,
        );
        await this.blogRepo.pointWorkingRevision(tx, id, created.id);
        return {
          id,
          version: dto.expectedVersion + 1,
          workingRevisionId: created.id,
          revisionNo: created.revisionNo,
        };
      }),
    );
  }

  async submit(_actorId: string, id: string, dto: ArticleActionDto) {
    await this.requirePost(id);
    const revision = await this.requireRevisionForPost(id, dto.revisionId);
    if (revision.reviewState !== 'draft') {
      throw new ConflictException('blog.revision_not_draft');
    }
    return this.prisma.$transaction(async (tx) => {
      const count = await this.blogRepo.conditionalBumpVersion(
        tx,
        id,
        dto.expectedVersion,
        { workingRevisionId: dto.revisionId },
      );
      if (count === 0) {
        throw new ConflictException('blog.version_conflict');
      }
      const updated = await this.blogRepo.updateRevisionReview(
        tx,
        dto.revisionId,
        { reviewState: 'in_review' },
      );
      return {
        id,
        version: dto.expectedVersion + 1,
        revisionId: dto.revisionId,
        reviewState: updated.reviewState,
      };
    });
  }

  async approve(actorId: string, id: string, dto: ArticleActionDto) {
    this.assertPublisher(actorId);
    await this.requirePost(id);
    const revision = await this.requireRevisionForPost(id, dto.revisionId);
    if (revision.reviewState !== 'in_review') {
      throw new ConflictException('blog.revision_not_in_review');
    }
    return this.prisma.$transaction(async (tx) => {
      const count = await this.blogRepo.conditionalBumpVersion(
        tx,
        id,
        dto.expectedVersion,
        { workingRevisionId: dto.revisionId },
      );
      if (count === 0) {
        throw new ConflictException('blog.version_conflict');
      }
      const updated = await this.blogRepo.updateRevisionReview(
        tx,
        dto.revisionId,
        {
          reviewState: 'approved',
          approvedAt: new Date(),
          approvedBy: actorId,
        },
      );
      return {
        id,
        version: dto.expectedVersion + 1,
        revisionId: dto.revisionId,
        reviewState: updated.reviewState,
        approvedAt: iso(updated.approvedAt),
        approvedBy: updated.approvedBy,
      };
    });
  }

  async publish(actorId: string, id: string, dto: PublishArticleDto) {
    this.assertPublisher(actorId);
    const existingPost = await this.requirePost(id);
    const key = dto.idempotencyKey?.trim() ?? '';

    // Replay: the same key + same revision is the publish that already
    // happened — answer with the current detail, bump nothing. A replay
    // after unpublish is NOT that publish anymore: fall through to a fresh
    // publish instead of claiming success while the post stays hidden.
    if (key !== '' && existingPost.lastPublishIdempotencyKey === key) {
      if (existingPost.publishedRevisionId !== dto.revisionId) {
        throw new ConflictException('blog.idempotency_conflict');
      }
      if (existingPost.state === 'published') {
        return this.getAdminDetail(id);
      }
    }

    const revision = await this.requireRevisionForPost(id, dto.revisionId);
    if (revision.reviewState !== 'approved') {
      throw new ConflictException('blog.revision_not_approved');
    }
    const author = await this.blogRepo.findAuthorById(revision.authorProfileId);
    if (!author || author.isActive !== true) {
      throw new ConflictException('blog.author_inactive');
    }
    if (revision.coverAssetId) {
      const cover = await this.blogRepo.findAssetById(revision.coverAssetId);
      if (!cover) {
        throw new NotFoundException('blog.asset_not_found');
      }
    }
    const missing = await this.blogRepo.findPublishedAssetsMissing(
      extractBlogMediaAssetIds(revision.bodyMarkdown),
    );
    if (missing.length > 0) {
      throw new ConflictException('blog.asset_missing');
    }

    const previous = existingPost.publishedRevisionId
      ? ((await this.blogRepo.findRevisionById(
          existingPost.publishedRevisionId,
        )) as unknown as RevisionRow | null)
      : null;
    const now = new Date();
    const contentChanged =
      previous === null || publicContentDiffers(previous, revision);
    const activeSlug = await this.blogRepo.findActiveSlugForEntity(
      'article',
      id,
    );

    await this.prisma.$transaction(async (tx) => {
      const count = await this.blogRepo.conditionalBumpVersion(
        tx,
        id,
        dto.expectedVersion,
        {
          state: 'published',
          workingRevisionId: dto.revisionId,
          publishedRevisionId: dto.revisionId,
          publishedCategoryId: revision.primaryCategoryId,
          publishedIndexingPolicy: revision.indexingPolicy,
          firstPublishedAt: existingPost.firstPublishedAt ?? now,
          lastPublicContentChangeAt: contentChanged
            ? now
            : existingPost.lastPublicContentChangeAt,
          lastPublishIdempotencyKey:
            key !== '' ? key : existingPost.lastPublishIdempotencyKey,
        },
      );
      if (count === 0) {
        throw new ConflictException('blog.version_conflict');
      }
      // Cover AND body-referenced media go live with this revision; marking
      // only the cover would leave body images `staged` forever.
      const assetIds = new Set(extractBlogMediaAssetIds(revision.bodyMarkdown));
      if (revision.coverAssetId) {
        assetIds.add(revision.coverAssetId);
      }
      for (const assetId of assetIds) {
        await this.blogRepo.markAssetActive(tx, assetId);
      }
      await this.audit.record(
        {
          actorId,
          action: 'blog.publish',
          targetType: 'blog',
          targetId: id,
          details: {
            revisionId: dto.revisionId,
            slug: activeSlug?.slug ?? null,
          },
        },
        tx,
      );
    });

    return this.getAdminDetail(id);
  }

  async unpublish(actorId: string, id: string, dto: UnpublishArticleDto) {
    this.assertPublisher(actorId);
    const existingPost = await this.requirePost(id);
    if (existingPost.state !== 'published') {
      throw new ConflictException('blog.post_not_published');
    }
    await this.prisma.$transaction(async (tx) => {
      const count = await this.blogRepo.conditionalBumpVersion(
        tx,
        id,
        dto.expectedVersion,
        {
          state: 'draft',
          publishedCategoryId: null,
          publishedIndexingPolicy: null,
        },
      );
      if (count === 0) {
        throw new ConflictException('blog.version_conflict');
      }
      await this.audit.record(
        {
          actorId,
          action: 'blog.unpublish',
          targetType: 'blog',
          targetId: id,
          details: { reason: dto.reason },
        },
        tx,
      );
    });
    return this.getAdminDetail(id);
  }

  async changeSlug(actorId: string, id: string, dto: ChangeSlugDto) {
    this.assertPublisher(actorId);
    await this.requirePost(id);
    const current = await this.blogRepo.findActiveSlugForEntity('article', id);
    if (current && current.slug === dto.slug) {
      throw new BadRequestException('blog.slug_unchanged');
    }
    const existing = await this.blogRepo.findSlug('article', dto.slug);
    const ownHistory =
      existing !== null &&
      existing.postId === id &&
      existing.kind === 'history';
    if (existing && !ownHistory) {
      throw new ConflictException('blog.slug_taken');
    }

    await this.runSlugTx(() =>
      this.prisma.$transaction(async (tx) => {
        const count = await this.blogRepo.conditionalBumpVersion(
          tx,
          id,
          dto.expectedVersion,
          {},
        );
        if (count === 0) {
          throw new ConflictException('blog.version_conflict');
        }
        if (current) {
          await this.blogRepo.updateSlugKind(current.id, 'history', tx);
        }
        if (ownHistory && existing) {
          await this.blogRepo.updateSlugKind(existing.id, 'active', tx);
        } else {
          await this.blogRepo.createSlug(
            { scope: 'article', slug: dto.slug, kind: 'active', postId: id },
            tx,
          );
        }
        await this.audit.record(
          {
            actorId,
            action: 'blog.change_slug',
            targetType: 'blog',
            targetId: id,
            details: {
              from: current?.slug ?? null,
              to: dto.slug,
              reason: dto.reason,
            },
          },
          tx,
        );
      }),
    );

    return { id, slug: dto.slug, version: dto.expectedVersion + 1 };
  }

  async restore(actorId: string, id: string, dto: RestoreArticleDto) {
    await this.requirePost(id);
    const source = await this.requireRevisionForPost(id, dto.revisionId);

    // Bump-first, same ordering as updateArticle (see there).
    return this.runVersionTx(() =>
      this.prisma.$transaction(async (tx) => {
        const count = await this.blogRepo.conditionalBumpVersion(
          tx,
          id,
          dto.expectedVersion,
          {},
        );
        if (count === 0) {
          throw new ConflictException('blog.version_conflict');
        }
        const latest = await this.blogRepo.latestRevisionNo(id, tx);
        const created = await this.blogRepo.createRevision(
          id,
          {
            title: source.title,
            excerpt: source.excerpt,
            bodyMarkdown: source.bodyMarkdown,
            seoTitle: source.seoTitle,
            seoDescription: source.seoDescription,
            indexingPolicy: source.indexingPolicy,
            noindexReason: source.noindexReason,
            primaryCategoryId: source.primaryCategoryId,
            authorProfileId: source.authorProfileId,
            coverAssetId: source.coverAssetId,
            coverAlt: source.coverAlt,
            reviewState: 'draft',
            createdBy: actorId,
            revisionNo: latest + 1,
          },
          tx,
        );
        await this.blogRepo.pointWorkingRevision(tx, id, created.id);
        await this.audit.record(
          {
            actorId,
            action: 'blog.restore',
            targetType: 'blog',
            targetId: id,
            details: {
              fromRevisionId: dto.revisionId,
              newRevisionId: created.id,
            },
          },
          tx,
        );
        return {
          id,
          version: dto.expectedVersion + 1,
          workingRevisionId: created.id,
          revisionNo: created.revisionNo,
        };
      }),
    );
  }

  // ------------------------------------------------------------- admin categories

  async createCategory(actorId: string, dto: CreateCategoryDto) {
    const existing = await this.blogRepo.findSlug('category', dto.slug);
    if (existing) {
      throw new ConflictException('blog.slug_taken');
    }
    const category = await this.runSlugTx(() =>
      this.prisma.$transaction(async (tx) => {
        const created = await this.blogRepo.createCategory(
          { name: dto.name, description: dto.description ?? '' },
          dto.slug,
          tx,
        );
        await this.audit.record(
          {
            actorId,
            action: 'blog.category_create',
            targetType: 'blog',
            targetId: created.id,
            details: { slug: dto.slug },
          },
          tx,
        );
        return created;
      }),
    );
    return {
      id: category.id,
      name: category.name,
      description: category.description,
      state: category.state,
      slug: dto.slug,
    };
  }

  async updateCategory(actorId: string, id: string, dto: UpdateCategoryDto) {
    const category = await this.blogRepo.findCategoryById(id);
    if (!category) {
      throw new NotFoundException('blog.category_not_found');
    }
    if (dto.state !== undefined && dto.state !== category.state) {
      this.assertPublisher(actorId);
    }
    const patch: { name?: string; description?: string; state?: string } = {};
    if (dto.name !== undefined) patch.name = dto.name;
    if (dto.description !== undefined) patch.description = dto.description;
    if (dto.state !== undefined) patch.state = dto.state;
    const changed = Object.keys(patch);

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await this.blogRepo.updateCategory(id, patch, tx);
      await this.audit.record(
        {
          actorId,
          action: 'blog.category_update',
          targetType: 'blog',
          targetId: id,
          details: { changed },
        },
        tx,
      );
      return row;
    });
    const activeSlug = await this.blogRepo.findActiveSlugForEntity(
      'category',
      id,
    );
    return {
      id: updated.id,
      name: updated.name,
      description: updated.description,
      state: updated.state,
      slug: activeSlug?.slug ?? null,
    };
  }

  async changeCategorySlug(
    actorId: string,
    id: string,
    dto: ChangeCategorySlugDto,
  ) {
    this.assertPublisher(actorId);
    const category = await this.blogRepo.findCategoryById(id);
    if (!category) {
      throw new NotFoundException('blog.category_not_found');
    }

    // Categories carry no optimistic-lock version, so serialize per category
    // with a transaction-scoped advisory lock and re-read the slug rows
    // INSIDE the tx: without it, two concurrent calls could both flip the
    // same active row to history and each create a different active slug,
    // leaving two actives (the unique index is only on (scope, slug)).
    await this.runSlugTx(() =>
      this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`blog-category-slug:${id}`}))`;
        const current = await this.blogRepo.findActiveSlugForEntity(
          'category',
          id,
          tx,
        );
        if (current && current.slug === dto.slug) {
          throw new BadRequestException('blog.slug_unchanged');
        }
        const existing = await this.blogRepo.findSlug('category', dto.slug, tx);
        const ownHistory =
          existing !== null &&
          existing.categoryId === id &&
          existing.kind === 'history';
        if (existing && !ownHistory) {
          throw new ConflictException('blog.slug_taken');
        }
        if (current) {
          await this.blogRepo.updateSlugKind(current.id, 'history', tx);
        }
        if (ownHistory && existing) {
          await this.blogRepo.updateSlugKind(existing.id, 'active', tx);
        } else {
          await this.blogRepo.createSlug(
            {
              scope: 'category',
              slug: dto.slug,
              kind: 'active',
              categoryId: id,
            },
            tx,
          );
        }
        await this.audit.record(
          {
            actorId,
            action: 'blog.category_change_slug',
            targetType: 'blog',
            targetId: id,
            details: {
              from: current?.slug ?? null,
              to: dto.slug,
              reason: dto.reason,
            },
          },
          tx,
        );
      }),
    );

    return { id, slug: dto.slug };
  }

  async listAdminCategories() {
    const [categories, ready] = await Promise.all([
      this.blogRepo.listAllCategories(),
      this.blogRepo.listCategoriesWithCounts(),
    ]);
    const counts = new Map(ready.map((row) => [row.id, row.articleCount]));
    return (
      categories as unknown as {
        id: string;
        name: string;
        description: string;
        state: string;
        slugs: { slug: string }[];
      }[]
    ).map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      state: row.state,
      slug: row.slugs[0]?.slug ?? null,
      articleCount: counts.get(row.id) ?? 0,
    }));
  }

  // ------------------------------------------------------------- admin authors

  async createAuthor(actorId: string, dto: CreateAuthorDto) {
    if (dto.avatarAssetId) {
      const avatar = await this.blogRepo.findAssetById(dto.avatarAssetId);
      if (!avatar) {
        throw new NotFoundException('blog.asset_not_found');
      }
    }
    const author = await this.prisma.$transaction(async (tx) => {
      const created = await this.blogRepo.createAuthor(
        {
          displayName: dto.displayName,
          bio: dto.bio ?? null,
          avatarAssetId: dto.avatarAssetId ?? null,
        },
        tx,
      );
      await this.audit.record(
        {
          actorId,
          action: 'blog.author_create',
          targetType: 'blog',
          targetId: created.id,
          details: { displayName: dto.displayName },
        },
        tx,
      );
      return created;
    });
    return this.toAuthorResponse(author);
  }

  async updateAuthor(actorId: string, id: string, dto: UpdateAuthorDto) {
    const author = await this.blogRepo.findAuthorById(id);
    if (!author) {
      throw new NotFoundException('blog.author_not_found');
    }
    if (dto.avatarAssetId) {
      const avatar = await this.blogRepo.findAssetById(dto.avatarAssetId);
      if (!avatar) {
        throw new NotFoundException('blog.asset_not_found');
      }
    }

    const sensitiveChanged =
      (dto.displayName !== undefined &&
        dto.displayName !== author.displayName) ||
      (dto.bio !== undefined && dto.bio !== author.bio) ||
      (dto.avatarAssetId !== undefined &&
        dto.avatarAssetId !== author.avatarAssetId) ||
      (dto.isActive !== undefined && dto.isActive !== author.isActive);
    if (sensitiveChanged) {
      const inUse = await this.blogRepo.authorUsedInPublishedRevision(id);
      if (inUse) {
        this.assertPublisher(actorId);
      }
    }

    const patch: {
      displayName?: string;
      bio?: string | null;
      avatarAssetId?: string | null;
      isActive?: boolean;
    } = {};
    if (dto.displayName !== undefined) patch.displayName = dto.displayName;
    if (dto.bio !== undefined) patch.bio = dto.bio;
    if (dto.avatarAssetId !== undefined) {
      patch.avatarAssetId = dto.avatarAssetId;
    }
    if (dto.isActive !== undefined) patch.isActive = dto.isActive;
    const changed = Object.keys(patch);

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await this.blogRepo.updateAuthor(id, patch, tx);
      await this.audit.record(
        {
          actorId,
          action: 'blog.author_update',
          targetType: 'blog',
          targetId: id,
          details: { changed },
        },
        tx,
      );
      return row;
    });
    return this.toAuthorResponse(updated);
  }

  async listAuthors() {
    const authors = await this.blogRepo.listAuthors();
    return (
      authors as unknown as {
        id: string;
        displayName: string;
        bio: string | null;
        avatarAssetId: string | null;
        isActive: boolean;
      }[]
    ).map((row) => this.toAuthorResponse(row));
  }

  private toAuthorResponse(row: {
    id: string;
    displayName: string;
    bio: string | null;
    avatarAssetId: string | null;
    isActive: boolean;
  }) {
    return {
      id: row.id,
      displayName: row.displayName,
      bio: row.bio,
      avatarAssetId: row.avatarAssetId,
      isActive: row.isActive,
    };
  }

  // ------------------------------------------------------------- assets

  async createAsset(actorId: string, buffer: Buffer, declaredMime: string) {
    const stored = await this.media.processAndStore(buffer, declaredMime);
    let row: { id: string };
    try {
      row = await this.blogRepo.createAsset({
        id: stored.assetId,
        objectKey: stored.objectKey,
        mime: stored.mime,
        byteSize: stored.byteSize,
        width: stored.width,
        height: stored.height,
        createdBy: actorId,
        state: 'staged',
      });
    } catch (error) {
      // Compensate: the bytes landed but the row did not — remove the file
      // so no orphan objectKey can be referenced later. A failed delete
      // must not mask the original error.
      try {
        await this.media.delete(stored.objectKey);
      } catch {
        // Cleanup is best-effort; the create error is the answer.
      }
      throw error;
    }
    return {
      id: row.id,
      previewUrl: `/api/admin/blog/assets/${row.id}/preview`,
      url: `/blog-media/${row.id}`,
      width: stored.width,
      height: stored.height,
      mime: 'image/webp',
      byteSize: stored.byteSize,
    };
  }

  async getAssetForPreview(assetId: string) {
    const asset = await this.blogRepo.findAssetById(assetId);
    if (!asset) {
      throw new NotFoundException('blog.asset_not_found');
    }
    return { objectKey: asset.objectKey, mime: asset.mime };
  }
}
