/**
 * Blog editorial wire types — the locked backend contract for
 * `/admin/blog/*` (admin SPA only). Field names mirror the DTOs exactly;
 * the backend pipe is `whitelist + forbidNonWhitelisted`, so request bodies
 * built from these types must not grow extra fields.
 */

export type BlogArticleState = "draft" | "published";
export type BlogReviewState = "draft" | "in_review" | "approved";
export type BlogIndexingPolicy = "index" | "noindex";

/** One row of `GET /admin/blog/articles` (paginated). */
export interface BlogArticleListItem {
  id: string;
  slug: string | null;
  state: BlogArticleState;
  /** Working revision title. */
  title: string;
  hasWorkingChanges: boolean;
  workingRevisionNo: number | null;
  publishedRevisionNo: number | null;
  firstPublishedAt: string | null;
  version: number;
  updatedAt: string;
}

/** Alias matching the brief's "article" wording for list rows. */
export type BlogArticle = BlogArticleListItem;

/** A full revision — `workingRevision` / `publishedRevision` of the detail. */
export interface BlogRevision {
  id: string;
  revisionNo: number;
  title: string;
  excerpt: string;
  bodyMarkdown: string;
  contentSchemaVersion: number;
  seoTitle: string | null;
  seoDescription: string | null;
  indexingPolicy: BlogIndexingPolicy;
  noindexReason: string | null;
  primaryCategoryId: string;
  authorProfileId: string;
  coverAssetId: string | null;
  coverAlt: string | null;
  reviewState: BlogReviewState;
  approvedAt: string | null;
  approvedBy: string | null;
  createdBy: string;
  createdAt: string;
}

/** Alias for call sites that read the contract's `FullRev` name. */
export type BlogFullRevision = BlogRevision;

/** One entry of the detail's revision history (no body content). */
export interface BlogRevisionSummary {
  id: string;
  revisionNo: number;
  reviewState: BlogReviewState;
  title: string;
  createdAt: string;
  approvedAt: string | null;
  approvedBy: string | null;
}

/** `GET /admin/blog/articles/:id` data. */
export interface BlogDetail {
  id: string;
  slug: string | null;
  state: BlogArticleState;
  version: number;
  firstPublishedAt: string | null;
  lastPublicContentChangeAt: string | null;
  workingRevision: BlogRevision | null;
  publishedRevision: BlogRevision | null;
  revisions: BlogRevisionSummary[];
  workingIsPublished: boolean;
}

/** Alias matching the brief's store field name. */
export type BlogArticleDetail = BlogDetail;

export interface BlogAuthor {
  id: string;
  displayName: string;
  bio: string | null;
  avatarAssetId: string | null;
  isActive: boolean;
}

export interface BlogCategory {
  id: string;
  name: string;
  description: string | null;
  state: BlogArticleState;
  slug: string | null;
}

/** `POST /admin/blog/assets/upload` data (multipart field `file`). */
export interface BlogAsset {
  id: string;
  previewUrl: string;
  url: string;
  width: number | null;
  height: number | null;
  mime: string;
  byteSize: number;
  /** Present when the backend returns it; uploads may omit it. */
  state?: string;
}
