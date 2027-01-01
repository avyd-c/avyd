import { z } from "zod";
import { BLOG_SLUG_MAX_LENGTH, BLOG_SLUG_RE } from "@/libs/blog-markdown";
import type { BlogIndexingPolicy } from "@/libs/blog-types";

/**
 * Blog article form schema (admin editor). Mirrors the create/update DTOs:
 * update deliberately has no `slug` — renaming goes through the dedicated
 * change-slug endpoint with its own reason.
 */

export const slugSchema = z
  .string()
  .trim()
  .min(1, "نامک الزامی است")
  .max(BLOG_SLUG_MAX_LENGTH, "نامک باید حداکثر ۸۰ کاراکتر باشد")
  .regex(BLOG_SLUG_RE, "نامک فقط می‌تواند شامل حروف انگلیسی کوچک، عدد و خط تیره باشد");

export const indexingPolicySchema = z.enum(["index", "noindex"]);
export type IndexingPolicy = z.infer<typeof indexingPolicySchema>;

const optionalText = (max: number, message: string) =>
  z.string().max(max, message).optional().nullable();

export const articleFormSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "عنوان الزامی است")
      .max(200, "عنوان باید حداکثر ۲۰۰ کاراکتر باشد"),
    slug: slugSchema,
    excerpt: z
      .string()
      .trim()
      .min(1, "خلاصه الزامی است")
      .max(500, "خلاصه باید حداکثر ۵۰۰ کاراکتر باشد"),
    bodyMarkdown: z
      .string()
      .min(1, "متن مقاله الزامی است")
      .max(200_000, "متن مقاله بیش از حد مجاز است"),
    // `min(1)` rather than `.uuid()`: an untouched select submits "" and must
    // surface this Persian message, not a uuid-format mismatch.
    primaryCategoryId: z.string().min(1, "دسته‌بندی را انتخاب کنید"),
    authorProfileId: z.string().min(1, "نویسنده را انتخاب کنید"),
    coverAssetId: z.string().optional().nullable(),
    coverAlt: optionalText(300, "متن جایگزین تصویر باید حداکثر ۳۰۰ کاراکتر باشد"),
    seoTitle: optionalText(200, "عنوان سئو باید حداکثر ۲۰۰ کاراکتر باشد"),
    seoDescription: optionalText(
      500,
      "توضیحات سئو باید حداکثر ۵۰۰ کاراکتر باشد",
    ),
    indexingPolicy: indexingPolicySchema.optional().default("index"),
    noindexReason: optionalText(
      500,
      "دلیل عدم نمایه‌سازی باید حداکثر ۵۰۰ کاراکتر باشد",
    ),
  })
  .superRefine((values, ctx) => {
    if (
      values.indexingPolicy === "noindex" &&
      (!values.noindexReason || values.noindexReason.trim() === "")
    ) {
      ctx.addIssue({
        code: "custom",
        message: "دلیل عدم نمایه‌سازی الزامی است",
        path: ["noindexReason"],
      });
    }
  });

export type BlogArticleValues = z.infer<typeof articleFormSchema>;
export type BlogArticleInput = z.input<typeof articleFormSchema>;

// ---------------------------------------------------------------------------
// Exact DTO bodies (whitelist pipe: no extra fields, empty optionals omitted)
// ---------------------------------------------------------------------------

export interface BlogCreatePayload {
  slug: string;
  title: string;
  excerpt: string;
  bodyMarkdown: string;
  primaryCategoryId: string;
  authorProfileId: string;
  coverAssetId?: string;
  coverAlt?: string;
  seoTitle?: string;
  seoDescription?: string;
  indexingPolicy?: BlogIndexingPolicy;
  noindexReason?: string;
}

export interface BlogUpdatePayload {
  expectedVersion: number;
  title: string;
  excerpt: string;
  bodyMarkdown: string;
  primaryCategoryId: string;
  authorProfileId: string;
  /** `null` clears the stored value on update (omitted would inherit it). */
  coverAssetId?: string | null;
  coverAlt?: string;
  seoTitle?: string | null;
  seoDescription?: string | null;
  indexingPolicy?: BlogIndexingPolicy;
  noindexReason?: string | null;
}

function nonEmpty(value: string | null | undefined): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

interface BlogOptionalArticleFields {
  coverAssetId?: string;
  coverAlt?: string;
  seoTitle?: string;
  seoDescription?: string;
  indexingPolicy?: BlogIndexingPolicy;
  noindexReason?: string;
}

function optionalArticleFields(
  values: BlogArticleValues,
): BlogOptionalArticleFields {
  const fields: BlogOptionalArticleFields = {};
  const coverAssetId = nonEmpty(values.coverAssetId);
  if (coverAssetId) fields.coverAssetId = coverAssetId;
  const coverAlt = nonEmpty(values.coverAlt);
  if (coverAlt) fields.coverAlt = coverAlt;
  const seoTitle = nonEmpty(values.seoTitle);
  if (seoTitle) fields.seoTitle = seoTitle;
  const seoDescription = nonEmpty(values.seoDescription);
  if (seoDescription) fields.seoDescription = seoDescription;
  if (values.indexingPolicy) fields.indexingPolicy = values.indexingPolicy;
  // A stale reason must not travel with an `index` policy.
  if (values.indexingPolicy === "noindex") {
    const noindexReason = nonEmpty(values.noindexReason);
    if (noindexReason) fields.noindexReason = noindexReason;
  }
  return fields;
}

/** Exact `POST /admin/blog/articles/create` body. */
export function toCreateArticlePayload(
  values: BlogArticleValues,
): BlogCreatePayload {
  return {
    slug: values.slug,
    title: values.title,
    excerpt: values.excerpt,
    bodyMarkdown: values.bodyMarkdown,
    primaryCategoryId: values.primaryCategoryId,
    authorProfileId: values.authorProfileId,
    ...optionalArticleFields(values),
  };
}

interface BlogOptionalUpdateFields {
  coverAssetId: string | null;
  coverAlt?: string;
  seoTitle: string | null;
  seoDescription: string | null;
  indexingPolicy: BlogArticleValues["indexingPolicy"];
  noindexReason: string | null;
}

/**
 * Update variant of the optional fields: the DTO inherits omitted fields
 * from the current working revision and treats `null` as an explicit clear,
 * so an emptied cover/SEO field must travel as `null`, not be omitted.
 */
function optionalUpdateFields(
  values: BlogArticleValues,
): BlogOptionalUpdateFields {
  const fields: BlogOptionalUpdateFields = {
    coverAssetId: nonEmpty(values.coverAssetId) ?? null,
    seoTitle: nonEmpty(values.seoTitle) ?? null,
    seoDescription: nonEmpty(values.seoDescription) ?? null,
    indexingPolicy: values.indexingPolicy,
    // A stale reason must not travel with an `index` policy.
    noindexReason:
      values.indexingPolicy === "noindex"
        ? (nonEmpty(values.noindexReason) ?? null)
        : null,
  };
  const coverAlt = nonEmpty(values.coverAlt);
  if (coverAlt) fields.coverAlt = coverAlt;
  return fields;
}

/** Exact `POST /admin/blog/articles/:id/update` body (creates a new revision). */
export function toUpdateArticlePayload(
  values: BlogArticleValues,
  expectedVersion: number,
): BlogUpdatePayload {
  return {
    expectedVersion,
    title: values.title,
    excerpt: values.excerpt,
    bodyMarkdown: values.bodyMarkdown,
    primaryCategoryId: values.primaryCategoryId,
    authorProfileId: values.authorProfileId,
    ...optionalUpdateFields(values),
  };
}
