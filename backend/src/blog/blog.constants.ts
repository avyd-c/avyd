/**
 * Closed blog vocabularies shared by DTOs (validation) and the service.
 * Const array + derived union — never a TypeScript enum. Values mirror the
 * PostgreSQL enums of the same names in `prisma/schema.prisma`.
 */
export const BLOG_POST_STATES = ['draft', 'published'] as const;
export type BlogPostState = (typeof BLOG_POST_STATES)[number];

export const BLOG_INDEXING_POLICIES = ['index', 'noindex'] as const;
export type BlogIndexingPolicy = (typeof BLOG_INDEXING_POLICIES)[number];

export const BLOG_CATEGORY_STATES = ['draft', 'published'] as const;
export type BlogCategoryState = (typeof BLOG_CATEGORY_STATES)[number];
