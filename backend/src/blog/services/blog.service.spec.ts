import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { BlogService } from './blog.service';

const ACTOR = randomUUID();
const POST_ID = randomUUID();
const REVISION_ID = randomUUID();
const PREV_REVISION_ID = randomUUID();
const CATEGORY_ID = randomUUID();
const AUTHOR_ID = randomUUID();
const COVER_ID = randomUUID();
const PUBLISHED_AT = new Date('2026-01-05T08:00:00.000Z');
const CHANGED_AT = new Date('2026-02-01T08:00:00.000Z');

function revision(overrides: Record<string, unknown> = {}) {
  return {
    id: REVISION_ID,
    postId: POST_ID,
    revisionNo: 2,
    title: 'Working title',
    excerpt: 'Working excerpt',
    bodyMarkdown: 'Working body',
    contentSchemaVersion: 1,
    seoTitle: null,
    seoDescription: null,
    indexingPolicy: 'index',
    noindexReason: null,
    primaryCategoryId: CATEGORY_ID,
    authorProfileId: AUTHOR_ID,
    coverAssetId: COVER_ID,
    coverAlt: 'Cover alt',
    reviewState: 'draft',
    approvedAt: null,
    approvedBy: null,
    createdBy: ACTOR,
    createdAt: PUBLISHED_AT,
    ...overrides,
  };
}

function post(overrides: Record<string, unknown> = {}) {
  return {
    id: POST_ID,
    state: 'draft',
    workingRevisionId: REVISION_ID,
    publishedRevisionId: null,
    publishedCategoryId: null,
    publishedIndexingPolicy: null,
    firstPublishedAt: null,
    lastPublicContentChangeAt: null,
    version: 3,
    lastPublishIdempotencyKey: null,
    createdBy: ACTOR,
    createdAt: PUBLISHED_AT,
    updatedAt: PUBLISHED_AT,
    ...overrides,
  };
}

function publicPostRow(overrides: Record<string, unknown> = {}) {
  return {
    id: POST_ID,
    state: 'published',
    publishedRevisionId: REVISION_ID,
    publishedCategoryId: CATEGORY_ID,
    firstPublishedAt: PUBLISHED_AT,
    lastPublicContentChangeAt: CHANGED_AT,
    publishedRevision: {
      ...revision({ reviewState: 'approved' }),
      coverAsset: { id: COVER_ID, width: 800, height: 600 },
      authorProfile: { displayName: 'Sara', bio: 'Writer' },
    },
    slugs: [{ slug: 'hello-world' }],
    publishedCategory: {
      id: CATEGORY_ID,
      name: 'Guides',
      slugs: [{ slug: 'guides' }],
    },
    ...overrides,
  };
}

function setup() {
  const repo = {
    findPostById: jest.fn(),
    findPostDetailRaw: jest.fn(),
    findActiveSlug: jest.fn(),
    findSlug: jest.fn(),
    findActiveSlugForEntity: jest.fn(),
    createPostWithRevisionAndSlug: jest.fn(),
    createRevision: jest.fn(),
    latestRevisionNo: jest.fn(),
    conditionalBumpVersion: jest.fn(),
    pointWorkingRevision: jest.fn(),
    updateRevisionReview: jest.fn(),
    findRevisionById: jest.fn(),
    findCategoryById: jest.fn(),
    createCategory: jest.fn(),
    updateCategory: jest.fn(),
    findAuthorById: jest.fn(),
    createAuthor: jest.fn(),
    updateAuthor: jest.fn(),
    listAdminPosts: jest.fn(),
    listCategoriesWithCounts: jest.fn(),
    listAllCategories: jest.fn(),
    listAuthors: jest.fn(),
    countPublishedByCategory: jest.fn(),
    findPublicList: jest.fn(),
    findPublicListByCategory: jest.fn(),
    findRelatedPublished: jest.fn(),
    findPublicBySlug: jest.fn(),
    findCategoryBySlug: jest.fn(),
    findReadyCategoryIds: jest.fn(),
    countPublicArticles: jest.fn(),
    listSitemapArticles: jest.fn(),
    listSitemapCategories: jest.fn(),
    countSitemapArticles: jest.fn(),
    countSitemapCategories: jest.fn(),
    findAssetById: jest.fn(),
    createAsset: jest.fn(),
    markAssetActive: jest.fn(),
    isAssetPubliclyReferenced: jest.fn(),
    findPublishedAssetsMissing: jest.fn(),
    updateSlugKind: jest.fn(),
    createSlug: jest.fn(),
    authorUsedInPublishedRevision: jest.fn(),
  };
  const media = {
    processAndStore: jest.fn(),
    read: jest.fn(),
    delete: jest.fn(),
  };
  const audit = { record: jest.fn().mockResolvedValue({ id: randomUUID() }) };
  const tx = { marker: 'tx', $executeRaw: jest.fn().mockResolvedValue(1) };
  const prisma = {
    $transaction: jest.fn(async (cb: (t: unknown) => Promise<unknown>) =>
      cb(tx),
    ),
  };
  const service = new BlogService(
    repo as never,
    media as never,
    audit as never,
    prisma as never,
  );

  // The references a create/update validates, all present by default.
  repo.findCategoryById.mockResolvedValue({ id: CATEGORY_ID });
  repo.findAuthorById.mockResolvedValue({ id: AUTHOR_ID, isActive: true });
  repo.findAssetById.mockResolvedValue({ id: COVER_ID });
  repo.findPublishedAssetsMissing.mockResolvedValue([]);
  repo.findSlug.mockResolvedValue(null);

  return { service, repo, media, audit, prisma, tx };
}

function articleDto(overrides: Record<string, unknown> = {}) {
  return {
    slug: 'hello-world',
    title: 'Hello',
    excerpt: 'Intro',
    bodyMarkdown: 'Body',
    primaryCategoryId: CATEGORY_ID,
    authorProfileId: AUTHOR_ID,
    coverAssetId: COVER_ID,
    ...overrides,
  } as never;
}

const savedEnv = {
  publisher: process.env.BLOG_PUBLISHER_USER_IDS,
  publicEnabled: process.env.BLOG_PUBLIC_ENABLED,
};

function restoreEnv() {
  if (savedEnv.publisher === undefined)
    delete process.env.BLOG_PUBLISHER_USER_IDS;
  else process.env.BLOG_PUBLISHER_USER_IDS = savedEnv.publisher;
  if (savedEnv.publicEnabled === undefined)
    delete process.env.BLOG_PUBLIC_ENABLED;
  else process.env.BLOG_PUBLIC_ENABLED = savedEnv.publicEnabled;
}

afterEach(restoreEnv);

describe('BlogService', () => {
  describe('createArticle', () => {
    it('rejects a taken slug without creating anything', async () => {
      const ctx = setup();
      ctx.repo.findSlug.mockResolvedValue({ id: randomUUID() });

      await expect(
        ctx.service.createArticle(ACTOR, articleDto()),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(ctx.repo.createPostWithRevisionAndSlug).not.toHaveBeenCalled();
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });

    it('maps a slug unique-violation race (P2002) to blog.slug_taken, not a 500', async () => {
      const ctx = setup();
      ctx.repo.findSlug.mockResolvedValue(null);
      ctx.repo.createPostWithRevisionAndSlug.mockRejectedValue({
        code: 'P2002',
      });

      await expect(
        ctx.service.createArticle(ACTOR, articleDto()),
      ).rejects.toThrow('blog.slug_taken');
    });

    it('rejects noindex without a reason and persists nothing', async () => {
      const ctx = setup();

      await expect(
        ctx.service.createArticle(
          ACTOR,
          articleDto({ indexingPolicy: 'noindex' }),
        ),
      ).rejects.toThrow('blog.noindex_reason_required');

      expect(ctx.repo.createPostWithRevisionAndSlug).not.toHaveBeenCalled();
    });

    it('creates the draft post, revision 1 and active slug in one tx', async () => {
      const ctx = setup();
      const newRevisionId = randomUUID();
      ctx.repo.createPostWithRevisionAndSlug.mockResolvedValue({
        post: { id: POST_ID },
        revision: { id: newRevisionId },
      });

      const result = await ctx.service.createArticle(ACTOR, articleDto());

      expect(result).toEqual({
        id: POST_ID,
        slug: 'hello-world',
        version: 1,
        workingRevisionId: newRevisionId,
      });
      expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(1);
    });
  });

  describe('updateArticle', () => {
    function updateSetup(ctx: ReturnType<typeof setup>) {
      ctx.repo.findPostById.mockResolvedValue(post());
      ctx.repo.findRevisionById.mockResolvedValue(revision());
      ctx.repo.latestRevisionNo.mockResolvedValue(2);
      ctx.repo.createRevision.mockResolvedValue({
        id: randomUUID(),
        revisionNo: 3,
      });
      return ctx;
    }

    it('rejects an unsafe markdown body and creates no revision', async () => {
      const ctx = updateSetup(setup());

      await expect(
        ctx.service.updateArticle(ACTOR, POST_ID, {
          expectedVersion: 3,
          bodyMarkdown: 'Hi <script>alert(1)</script>',
        } as never),
      ).rejects.toThrow('blog.content_unsafe');

      expect(ctx.repo.createRevision).not.toHaveBeenCalled();
      expect(ctx.repo.conditionalBumpVersion).not.toHaveBeenCalled();
    });

    it('fails with a version conflict when the bump matches nothing', async () => {
      const ctx = updateSetup(setup());
      ctx.repo.conditionalBumpVersion.mockResolvedValue(0);

      await expect(
        ctx.service.updateArticle(ACTOR, POST_ID, {
          expectedVersion: 3,
          title: 'New title',
        } as never),
      ).rejects.toBeInstanceOf(ConflictException);

      // The revision is created inside the tx, so the rolled-back bump
      // discards it — the conflict is the only outcome that escapes.
      expect(ctx.repo.conditionalBumpVersion).toHaveBeenCalledTimes(1);
    });

    it('creates a new revision on a matching version', async () => {
      const ctx = updateSetup(setup());
      ctx.repo.conditionalBumpVersion.mockResolvedValue(1);
      const newRevisionId = randomUUID();
      ctx.repo.createRevision.mockResolvedValue({
        id: newRevisionId,
        revisionNo: 3,
      });

      const result = await ctx.service.updateArticle(ACTOR, POST_ID, {
        expectedVersion: 3,
        title: 'New title',
      } as never);

      expect(result).toEqual({
        id: POST_ID,
        version: 4,
        workingRevisionId: newRevisionId,
        revisionNo: 3,
      });
    });
  });

  describe('submit / approve', () => {
    it('rejects submit when the revision is not a draft', async () => {
      const ctx = setup();
      ctx.repo.findPostById.mockResolvedValue(post());
      ctx.repo.findRevisionById.mockResolvedValue(
        revision({ reviewState: 'approved' }),
      );

      await expect(
        ctx.service.submit(ACTOR, POST_ID, {
          revisionId: REVISION_ID,
          expectedVersion: 3,
        } as never),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(ctx.repo.conditionalBumpVersion).not.toHaveBeenCalled();
      expect(ctx.repo.updateRevisionReview).not.toHaveBeenCalled();
    });

    it('forbids approve for a non-publisher when the allow-list is set', async () => {
      process.env.BLOG_PUBLISHER_USER_IDS = randomUUID();
      const ctx = setup();

      await expect(
        ctx.service.approve(ACTOR, POST_ID, {
          revisionId: REVISION_ID,
          expectedVersion: 3,
        } as never),
      ).rejects.toBeInstanceOf(ForbiddenException);

      expect(ctx.repo.conditionalBumpVersion).not.toHaveBeenCalled();
      expect(ctx.repo.updateRevisionReview).not.toHaveBeenCalled();
    });

    it('allows approve for any admin when no publisher list is configured', async () => {
      delete process.env.BLOG_PUBLISHER_USER_IDS;
      const ctx = setup();
      ctx.repo.findPostById.mockResolvedValue(post());
      ctx.repo.findRevisionById.mockResolvedValue(
        revision({ reviewState: 'in_review' }),
      );
      ctx.repo.conditionalBumpVersion.mockResolvedValue(1);
      ctx.repo.updateRevisionReview.mockResolvedValue(
        revision({ reviewState: 'approved', approvedBy: ACTOR }),
      );

      const result = await ctx.service.approve(ACTOR, POST_ID, {
        revisionId: REVISION_ID,
        expectedVersion: 3,
      } as never);

      expect(result.reviewState).toBe('approved');
      expect(ctx.repo.updateRevisionReview).toHaveBeenCalledWith(
        expect.anything(),
        REVISION_ID,
        expect.objectContaining({ reviewState: 'approved', approvedBy: ACTOR }),
      );
    });
  });

  describe('publish', () => {
    function publishSetup(ctx: ReturnType<typeof setup>) {
      delete process.env.BLOG_PUBLISHER_USER_IDS;
      const target = revision({ reviewState: 'approved' });
      const previous = revision({
        id: PREV_REVISION_ID,
        title: 'Old title',
        reviewState: 'approved',
      });
      ctx.repo.findPostById.mockResolvedValue(
        post({
          state: 'published',
          publishedRevisionId: PREV_REVISION_ID,
          publishedCategoryId: CATEGORY_ID,
          firstPublishedAt: PUBLISHED_AT,
          lastPublicContentChangeAt: PUBLISHED_AT,
        }),
      );
      ctx.repo.findRevisionById.mockImplementation((id: string) =>
        Promise.resolve(id === REVISION_ID ? target : previous),
      );
      ctx.repo.findPostDetailRaw.mockResolvedValue({
        ...post({ state: 'published' }),
        workingRevision: target,
        publishedRevision: target,
        revisions: [],
        slugs: [{ id: randomUUID(), slug: 'hello-world' }],
      });
      ctx.repo.conditionalBumpVersion.mockResolvedValue(1);
      ctx.repo.markAssetActive.mockResolvedValue(undefined);
      ctx.repo.findActiveSlugForEntity.mockResolvedValue({
        id: randomUUID(),
        slug: 'hello-world',
      });
      return ctx;
    }

    it('rejects a revision that is not approved and bumps nothing', async () => {
      const ctx = setup();
      delete process.env.BLOG_PUBLISHER_USER_IDS;
      ctx.repo.findPostById.mockResolvedValue(post());
      ctx.repo.findRevisionById.mockResolvedValue(
        revision({ reviewState: 'in_review' }),
      );

      await expect(
        ctx.service.publish(ACTOR, POST_ID, {
          revisionId: REVISION_ID,
          expectedVersion: 3,
        } as never),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(ctx.repo.conditionalBumpVersion).not.toHaveBeenCalled();
    });

    it('publishes with denormalised pointers and audits inside the tx', async () => {
      const ctx = publishSetup(setup());
      const before = Date.now();

      await ctx.service.publish(ACTOR, POST_ID, {
        revisionId: REVISION_ID,
        expectedVersion: 3,
        idempotencyKey: 'publish-1',
      } as never);

      const patch = (
        ctx.repo.conditionalBumpVersion.mock.calls[0] as unknown[]
      )[3] as Record<string, unknown>;
      expect(patch.state).toBe('published');
      expect(patch.publishedRevisionId).toBe(REVISION_ID);
      expect(patch.publishedCategoryId).toBe(CATEGORY_ID);
      expect(patch.publishedIndexingPolicy).toBe('index');
      // First publish time is frozen; a content change moves lastPublic*.
      expect(patch.firstPublishedAt).toEqual(PUBLISHED_AT);
      expect(patch.lastPublicContentChangeAt).toBeInstanceOf(Date);
      expect(
        (patch.lastPublicContentChangeAt as Date).getTime(),
      ).toBeGreaterThanOrEqual(before - 1000);
      expect(patch.lastPublishIdempotencyKey).toBe('publish-1');
      expect(ctx.repo.markAssetActive).toHaveBeenCalledWith(
        expect.anything(),
        COVER_ID,
      );
      expect(ctx.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: ACTOR,
          action: 'blog.publish',
          targetType: 'blog',
          targetId: POST_ID,
        }),
        expect.anything(),
      );
    });

    it('replays the same idempotency key without a second bump', async () => {
      const ctx = publishSetup(setup());
      ctx.repo.findPostById.mockResolvedValue(
        post({
          state: 'published',
          publishedRevisionId: REVISION_ID,
          lastPublishIdempotencyKey: 'publish-1',
        }),
      );

      await ctx.service.publish(ACTOR, POST_ID, {
        revisionId: REVISION_ID,
        expectedVersion: 4,
        idempotencyKey: 'publish-1',
      } as never);

      expect(ctx.repo.conditionalBumpVersion).not.toHaveBeenCalled();
      expect(ctx.audit.record).not.toHaveBeenCalled();
    });

    it('does not replay after unpublish: same key performs a fresh publish', async () => {
      const ctx = publishSetup(setup());
      ctx.repo.findPostById.mockResolvedValue(
        post({
          state: 'draft',
          publishedRevisionId: REVISION_ID,
          lastPublishIdempotencyKey: 'publish-1',
        }),
      );

      await ctx.service.publish(ACTOR, POST_ID, {
        revisionId: REVISION_ID,
        expectedVersion: 5,
        idempotencyKey: 'publish-1',
      } as never);

      expect(ctx.repo.conditionalBumpVersion).toHaveBeenCalledTimes(1);
      expect(ctx.audit.record).toHaveBeenCalledTimes(1);
    });

    it('marks body-referenced assets active, not only the cover', async () => {
      const ctx = publishSetup(setup());
      const bodyAssetId = randomUUID();
      const target = revision({
        reviewState: 'approved',
        bodyMarkdown: `متن ![عکس](/blog-media/${bodyAssetId})`,
        coverAssetId: COVER_ID,
      });
      ctx.repo.findRevisionById.mockResolvedValue(target);

      await ctx.service.publish(ACTOR, POST_ID, {
        revisionId: REVISION_ID,
        expectedVersion: 4,
      } as never);

      expect(ctx.repo.markAssetActive).toHaveBeenCalledWith(
        expect.anything(),
        bodyAssetId,
      );
      expect(ctx.repo.markAssetActive).toHaveBeenCalledWith(
        expect.anything(),
        COVER_ID,
      );
    });

    it('conflicts when the idempotency key was used for another revision', async () => {
      const ctx = publishSetup(setup());
      ctx.repo.findPostById.mockResolvedValue(
        post({
          state: 'published',
          publishedRevisionId: PREV_REVISION_ID,
          lastPublishIdempotencyKey: 'publish-1',
        }),
      );

      await expect(
        ctx.service.publish(ACTOR, POST_ID, {
          revisionId: REVISION_ID,
          expectedVersion: 4,
          idempotencyKey: 'publish-1',
        } as never),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(ctx.repo.conditionalBumpVersion).not.toHaveBeenCalled();
    });
  });

  describe('unpublish + public read', () => {
    it('makes the public article 404 after unpublish', async () => {
      delete process.env.BLOG_PUBLISHER_USER_IDS;
      const ctx = setup();
      ctx.repo.findPostById.mockResolvedValue(
        post({ state: 'published', publishedRevisionId: REVISION_ID }),
      );
      ctx.repo.conditionalBumpVersion.mockResolvedValue(1);
      ctx.repo.findPostDetailRaw.mockResolvedValue({
        ...post({ state: 'draft' }),
        workingRevision: revision(),
        publishedRevision: revision(),
        revisions: [],
        slugs: [{ id: randomUUID(), slug: 'hello-world' }],
      });

      await ctx.service.unpublish(ACTOR, POST_ID, {
        expectedVersion: 3,
        reason: 'outdated',
      } as never);

      const patch = (
        ctx.repo.conditionalBumpVersion.mock.calls[0] as unknown[]
      )[3] as Record<string, unknown>;
      expect(patch.state).toBe('draft');
      expect(patch.publishedCategoryId).toBeNull();

      // The row now reads as a draft: the public slug must not serve it.
      ctx.repo.findPublicBySlug.mockResolvedValue({
        slugRow: { id: randomUUID(), slug: 'hello-world', kind: 'active' },
        post: publicPostRow({ state: 'draft' }),
      });
      await expect(
        ctx.service.getPublicArticle('hello-world'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('changeSlug', () => {
    function slugSetup(ctx: ReturnType<typeof setup>) {
      delete process.env.BLOG_PUBLISHER_USER_IDS;
      ctx.repo.findPostById.mockResolvedValue(post());
      ctx.repo.findActiveSlugForEntity.mockResolvedValue({
        id: randomUUID(),
        slug: 'old-slug',
      });
      ctx.repo.conditionalBumpVersion.mockResolvedValue(1);
      ctx.repo.updateSlugKind.mockResolvedValue({});
      ctx.repo.createSlug.mockResolvedValue({});
      return ctx;
    }

    it('reactivates the post own history slug', async () => {
      const ctx = slugSetup(setup());
      const historyId = randomUUID();
      ctx.repo.findSlug.mockResolvedValue({
        id: historyId,
        slug: 'hello-world',
        kind: 'history',
        postId: POST_ID,
        categoryId: null,
      });

      const result = await ctx.service.changeSlug(ACTOR, POST_ID, {
        slug: 'hello-world',
        expectedVersion: 3,
        reason: 'restore',
      } as never);

      expect(result.slug).toBe('hello-world');
      expect(ctx.repo.updateSlugKind).toHaveBeenCalledWith(
        historyId,
        'active',
        expect.anything(),
      );
      expect(ctx.repo.createSlug).not.toHaveBeenCalled();
    });

    it('refuses a slug owned by another post and bumps nothing', async () => {
      const ctx = slugSetup(setup());
      ctx.repo.findSlug.mockResolvedValue({
        id: randomUUID(),
        slug: 'taken',
        kind: 'active',
        postId: randomUUID(),
        categoryId: null,
      });

      await expect(
        ctx.service.changeSlug(ACTOR, POST_ID, {
          slug: 'taken',
          expectedVersion: 3,
          reason: 'steal',
        } as never),
      ).rejects.toBeInstanceOf(ConflictException);

      expect(ctx.repo.conditionalBumpVersion).not.toHaveBeenCalled();
      expect(ctx.repo.updateSlugKind).not.toHaveBeenCalled();
    });
  });

  describe('public reads', () => {
    it('404s a public list page beyond the last one', async () => {
      const ctx = setup();
      ctx.repo.countPublicArticles.mockResolvedValue(12);

      await expect(ctx.service.listPublicArticles(2)).rejects.toThrow(
        'blog.page_not_found',
      );

      expect(ctx.repo.findPublicList).not.toHaveBeenCalled();
    });

    it('redirects a history article slug to the active slug', async () => {
      const ctx = setup();
      ctx.repo.findPublicBySlug.mockResolvedValue({
        slugRow: { id: randomUUID(), slug: 'old-slug', kind: 'history' },
        post: publicPostRow(),
      });
      ctx.repo.findActiveSlugForEntity.mockResolvedValue({
        id: randomUUID(),
        slug: 'hello-world',
      });

      const result = await ctx.service.getPublicArticle('old-slug');

      expect(result).toEqual({
        kind: 'redirect',
        target: { type: 'article', slug: 'hello-world' },
      });
    });

    it('serves the published article with related posts', async () => {
      const ctx = setup();
      ctx.repo.findPublicBySlug.mockResolvedValue({
        slugRow: { id: randomUUID(), slug: 'hello-world', kind: 'active' },
        post: publicPostRow(),
      });
      ctx.repo.findReadyCategoryIds.mockResolvedValue([CATEGORY_ID]);
      ctx.repo.findRelatedPublished.mockResolvedValue([]);

      const result = await ctx.service.getPublicArticle('hello-world');

      expect(result.kind).toBe('article');
      if (result.kind === 'article') {
        expect(result.article.slug).toBe('hello-world');
        expect(result.article.bodyMarkdown).toBe('Working body');
        expect(result.article.category).toEqual({
          slug: 'guides',
          name: 'Guides',
        });
        expect(result.article.author.displayName).toBe('Sara');
        expect(result.article.related).toEqual([]);
      }
    });

    it('hides the category on cards while it is not ready, shows indexable at 3', async () => {
      const ctx = setup();
      ctx.repo.findCategoryBySlug.mockResolvedValue({
        slugRow: { id: randomUUID(), slug: 'guides', kind: 'active' },
        category: {
          id: CATEGORY_ID,
          name: 'Guides',
          description: 'How-tos',
          state: 'published',
          slugs: [{ slug: 'guides' }],
        },
      });
      ctx.repo.findPublicListByCategory.mockResolvedValue([]);
      ctx.repo.findReadyCategoryIds.mockResolvedValue([]);

      ctx.repo.countPublishedByCategory.mockResolvedValue(2);
      const notReady = await ctx.service.getPublicCategory('guides', 1);
      expect(notReady.kind).toBe('ok');
      if (notReady.kind === 'ok') {
        expect(notReady.category.indexable).toBe(false);
        expect(notReady.category.articleCount).toBe(2);
      }

      ctx.repo.countPublishedByCategory.mockResolvedValue(3);
      const ready = await ctx.service.getPublicCategory('guides', 1);
      if (ready.kind === 'ok') {
        expect(ready.category.indexable).toBe(true);
      }
    });

    it('slices the sitemap across the articles-to-categories boundary', async () => {
      const ctx = setup();
      ctx.repo.countSitemapArticles.mockResolvedValue(2);
      ctx.repo.countSitemapCategories.mockResolvedValue(2);
      ctx.repo.listSitemapArticles.mockResolvedValue([
        {
          id: randomUUID(),
          firstPublishedAt: PUBLISHED_AT,
          lastPublicContentChangeAt: CHANGED_AT,
          slugs: [{ slug: 'a-one' }],
        },
        {
          id: randomUUID(),
          firstPublishedAt: PUBLISHED_AT,
          lastPublicContentChangeAt: null,
          slugs: [{ slug: 'a-two' }],
        },
      ]);
      ctx.repo.listSitemapCategories.mockImplementation((skip: number) =>
        Promise.resolve(
          skip === 0
            ? [
                {
                  id: randomUUID(),
                  updatedAt: CHANGED_AT,
                  slugs: [{ slug: 'cats' }],
                },
              ]
            : [
                {
                  id: randomUUID(),
                  updatedAt: CHANGED_AT,
                  slugs: [{ slug: 'dogs' }],
                },
              ],
        ),
      );

      const page1 = await ctx.service.getPublicSitemap(1, 3);
      expect(page1.total).toBe(4);
      expect(page1.items.map((i) => i.path)).toEqual([
        '/blog/articles/a-one',
        '/blog/articles/a-two',
        '/blog/category/cats',
      ]);
      expect(page1.items[0].lastmod).toBe(CHANGED_AT.toISOString());

      const page2 = await ctx.service.getPublicSitemap(2, 3);
      expect(page2.items.map((i) => i.path)).toEqual(['/blog/category/dogs']);
      expect(page2.total).toBe(4);
    });

    it('answers 404 when the public blog is disabled', async () => {
      process.env.BLOG_PUBLIC_ENABLED = 'false';
      const ctx = setup();

      await expect(ctx.service.listPublicArticles(1)).rejects.toThrow(
        'blog.public_disabled',
      );

      expect(ctx.repo.countPublicArticles).not.toHaveBeenCalled();
    });

    it('404s a public asset that is not publicly referenced', async () => {
      const ctx = setup();
      const assetId = randomUUID();
      ctx.repo.findAssetById.mockResolvedValue({
        id: assetId,
        objectKey: 'x.webp',
      });
      ctx.repo.isAssetPubliclyReferenced.mockResolvedValue(false);

      await expect(ctx.service.getPublicAsset(assetId)).rejects.toThrow(
        'blog.asset_not_found',
      );
    });
  });

  describe('updateAuthor publisher gate', () => {
    it('requires publisher rights to deactivate an author used in a published revision', async () => {
      const ctx = setup();
      const authorId = randomUUID();
      process.env.BLOG_PUBLISHER_USER_IDS = randomUUID();
      ctx.repo.findAuthorById.mockResolvedValue({
        id: authorId,
        displayName: 'تحریریه',
        bio: null,
        avatarAssetId: null,
        isActive: true,
      });
      ctx.repo.authorUsedInPublishedRevision.mockResolvedValue(true);

      await expect(
        ctx.service.updateAuthor(ACTOR, authorId, { isActive: false } as never),
      ).rejects.toThrow('blog.publisher_required');

      expect(ctx.repo.updateAuthor).not.toHaveBeenCalled();
    });
  });
});
