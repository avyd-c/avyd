import { describe, expect, it } from "vitest";
import {
  articleFormSchema,
  slugSchema,
  toCreateArticlePayload,
  toUpdateArticlePayload,
  type BlogArticleValues,
} from "./blog";

const validValues: BlogArticleValues = {
  title: "عنوان مقاله",
  slug: "hello-world",
  excerpt: "خلاصه مقاله",
  bodyMarkdown: "# متن\n\nبدنه مقاله",
  primaryCategoryId: "cat-1",
  authorProfileId: "author-1",
  coverAssetId: undefined,
  coverAlt: undefined,
  seoTitle: undefined,
  seoDescription: undefined,
  indexingPolicy: "index",
  noindexReason: undefined,
};

describe("slugSchema", () => {
  it("accepts lowercase kebab slugs up to 80 chars", () => {
    expect(slugSchema.safeParse("hello-world-2").success).toBe(true);
    expect(slugSchema.safeParse("a".repeat(80)).success).toBe(true);
  });

  it("rejects Persian, uppercase, spaces and over-length slugs in Persian", () => {
    for (const bad of ["سلام", "Hello", "hello world", "-a", "a-", "a--b"]) {
      const res = slugSchema.safeParse(bad);
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.issues[0].message).toBe(
          "نامک فقط می‌تواند شامل حروف انگلیسی کوچک، عدد و خط تیره باشد",
        );
      }
    }
    const tooLong = slugSchema.safeParse("a".repeat(81));
    expect(tooLong.success).toBe(false);
    if (!tooLong.success) {
      expect(tooLong.error.issues[0].message).toBe(
        "نامک باید حداکثر ۸۰ کاراکتر باشد",
      );
    }
  });

  it("requires a slug", () => {
    const res = slugSchema.safeParse("");
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.issues[0].message).toBe("نامک الزامی است");
    }
  });
});

describe("articleFormSchema", () => {
  it("accepts a complete article", () => {
    expect(articleFormSchema.safeParse(validValues).success).toBe(true);
  });

  it("requires a title", () => {
    const res = articleFormSchema.safeParse({ ...validValues, title: "" });
    expect(res.success).toBe(false);
    if (!res.success) {
      const issue = res.error.issues.find(
        (item) => item.path[0] === "title",
      );
      expect(issue?.message).toBe("عنوان الزامی است");
    }
  });

  it("requires category and author (empty select values)", () => {
    const res = articleFormSchema.safeParse({
      ...validValues,
      primaryCategoryId: "",
      authorProfileId: "",
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      const paths = res.error.issues.map((item) => item.path[0]);
      expect(paths).toContain("primaryCategoryId");
      expect(paths).toContain("authorProfileId");
    }
  });

  it("requires a noindex reason when indexingPolicy is noindex", () => {
    const res = articleFormSchema.safeParse({
      ...validValues,
      indexingPolicy: "noindex",
      noindexReason: "  ",
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      const issue = res.error.issues.find(
        (item) => item.path[0] === "noindexReason",
      );
      expect(issue?.message).toBe("دلیل عدم نمایه‌سازی الزامی است");
    }
  });

  it("accepts noindex with a reason", () => {
    expect(
      articleFormSchema.safeParse({
        ...validValues,
        indexingPolicy: "noindex",
        noindexReason: "محتوای آزمایشی",
      }).success,
    ).toBe(true);
  });

  it("defaults indexingPolicy to index", () => {
    const res = articleFormSchema.safeParse({
      ...validValues,
      indexingPolicy: undefined,
    });
    expect(res.success).toBe(true);
    if (res.success) expect(res.data.indexingPolicy).toBe("index");
  });
});

describe("article payload builders", () => {
  it("create payload carries slug and omits empty optionals", () => {
    expect(toCreateArticlePayload(validValues)).toEqual({
      slug: "hello-world",
      title: "عنوان مقاله",
      excerpt: "خلاصه مقاله",
      bodyMarkdown: "# متن\n\nبدنه مقاله",
      primaryCategoryId: "cat-1",
      authorProfileId: "author-1",
      indexingPolicy: "index",
    });
  });

  it("create payload includes filled optionals", () => {
    expect(
      toCreateArticlePayload({
        ...validValues,
        coverAssetId: "asset-1",
        coverAlt: "جلد",
        seoTitle: "سئو",
        seoDescription: "توضیح",
        indexingPolicy: "noindex",
        noindexReason: "آزمایشی",
      }),
    ).toEqual(
      expect.objectContaining({
        coverAssetId: "asset-1",
        coverAlt: "جلد",
        seoTitle: "سئو",
        seoDescription: "توضیح",
        indexingPolicy: "noindex",
        noindexReason: "آزمایشی",
      }),
    );
  });

  it("update payload has expectedVersion, never slug, and clears emptied nullable fields with null", () => {
    const payload = toUpdateArticlePayload(
      { ...validValues, noindexReason: "دلیل قدیمی" },
      7,
    );
    expect(payload).toEqual(
      expect.objectContaining({
        expectedVersion: 7,
        title: "عنوان مقاله",
        indexingPolicy: "index",
        // Omitted would inherit the old values; null clears them, and a
        // stale noindex reason must not survive an `index` policy.
        coverAssetId: null,
        seoTitle: null,
        seoDescription: null,
        noindexReason: null,
      }),
    );
    expect(payload).not.toHaveProperty("slug");
  });
});
