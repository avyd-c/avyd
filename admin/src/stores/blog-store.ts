import { create } from "zustand";
import { api, getHttpStatus, unwrap, type ApiEnvelope } from "@/libs/api";
import { statusMessage } from "@/libs/status-message";
import {
  toCreateArticlePayload,
  toUpdateArticlePayload,
  type BlogArticleValues,
} from "@/schemas/blog";
import type {
  BlogArticleListItem,
  BlogArticleState,
  BlogAsset,
  BlogAuthor,
  BlogCategory,
  BlogDetail,
} from "@/libs/blog-types";

export interface FetchArticlesParams {
  page?: number;
  search?: string;
  /** `"all"` (or omitted/empty) means no state filter. */
  state?: BlogArticleState | "all" | "";
}

export interface CreateAuthorInput {
  displayName: string;
  bio?: string | null;
  avatarAssetId?: string | null;
}

export interface UpdateAuthorInput {
  displayName?: string;
  bio?: string | null;
  avatarAssetId?: string | null;
  isActive?: boolean;
}

export interface CreateCategoryInput {
  name: string;
  slug: string;
  description?: string | null;
}

export interface UpdateCategoryInput {
  name?: string;
  description?: string | null;
  state?: BlogArticleState;
}

interface BlogState {
  articles: BlogArticleListItem[];
  totalPages: number;
  pending: boolean;
  error: string | null;
  /** HTTP status behind `error` (409 = version conflict), for the editor. */
  errorStatus: number | null;
  detail: BlogDetail | null;
  authors: BlogAuthor[];
  categories: BlogCategory[];
  pendingMutation: boolean;
  requestId: number;
  detailRequestId: number;
  fetchArticles: (params: FetchArticlesParams) => Promise<boolean>;
  fetchDetail: (id: string) => Promise<BlogDetail | null>;
  fetchAuthors: () => Promise<boolean>;
  fetchCategories: () => Promise<boolean>;
  createArticle: (
    values: BlogArticleValues,
  ) => Promise<{ id: string; message: string } | null>;
  updateArticle: (
    id: string,
    values: BlogArticleValues,
  ) => Promise<string | null>;
  submitRevision: (
    id: string,
    revisionId: string,
    version: number,
  ) => Promise<string | null>;
  approveRevision: (
    id: string,
    revisionId: string,
    version: number,
  ) => Promise<string | null>;
  publishArticle: (
    id: string,
    revisionId: string,
    version: number,
    idempotencyKey?: string,
  ) => Promise<string | null>;
  unpublishArticle: (
    id: string,
    version: number,
    reason: string,
  ) => Promise<string | null>;
  changeSlug: (
    id: string,
    slug: string,
    version: number,
    reason: string,
  ) => Promise<string | null>;
  restoreRevision: (
    id: string,
    revisionId: string,
    version: number,
  ) => Promise<string | null>;
  uploadAsset: (file: File) => Promise<BlogAsset | null>;
  createAuthor: (
    input: CreateAuthorInput,
  ) => Promise<{ author: BlogAuthor; message: string } | null>;
  updateAuthor: (id: string, input: UpdateAuthorInput) => Promise<string | null>;
  createCategory: (
    input: CreateCategoryInput,
  ) => Promise<{ category: BlogCategory; message: string } | null>;
  updateCategory: (
    id: string,
    input: UpdateCategoryInput,
  ) => Promise<string | null>;
  changeCategorySlug: (
    id: string,
    slug: string,
    reason: string,
  ) => Promise<string | null>;
  resetBlog: () => void;
}

const articlePath = (id: string) =>
  `/admin/blog/articles/${encodeURIComponent(id)}`;

function upsertAuthor(authors: BlogAuthor[], author: BlogAuthor): BlogAuthor[] {
  if (authors.some((item) => item.id === author.id)) {
    return authors.map((item) => (item.id === author.id ? author : item));
  }
  return [...authors, author];
}

function upsertCategory(
  categories: BlogCategory[],
  category: BlogCategory,
): BlogCategory[] {
  if (categories.some((item) => item.id === category.id)) {
    return categories.map((item) =>
      item.id === category.id ? category : item,
    );
  }
  return [...categories, category];
}

function nonEmpty(value: string | null | undefined): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

export const useBlogStore = create<BlogState>((set, get) => {
  /**
   * Shared mutation shell (coupons-store pattern): `pendingMutation` while
   * in flight, Persian `error` (+ HTTP status) and `null` on failure, the
   * envelope message on success. Callers refetch what they display.
   */
  const runMutation = async <T,>(
    request: () => Promise<{ data: ApiEnvelope<T> }>,
    fallbackMessage: string,
  ): Promise<{ data: T; message: string } | null> => {
    set({ pendingMutation: true, error: null, errorStatus: null });
    try {
      const res = await request();
      return {
        data: unwrap(res.data),
        message: res.data?.message ?? fallbackMessage,
      };
    } catch (err) {
      set({ error: statusMessage(err), errorStatus: getHttpStatus(err) ?? null });
      return null;
    } finally {
      set({ pendingMutation: false });
    }
  };

  const postRevisionAction = async (
    id: string,
    action: "submit" | "approve" | "publish" | "restore",
    body: Record<string, unknown>,
    fallbackMessage: string,
  ): Promise<string | null> => {
    const result = await runMutation(
      () => api.post<ApiEnvelope<unknown>>(`${articlePath(id)}/${action}`, body),
      fallbackMessage,
    );
    return result?.message ?? null;
  };

  return {
    articles: [],
    totalPages: 0,
    pending: false,
    error: null,
    errorStatus: null,
    detail: null,
    authors: [],
    categories: [],
    pendingMutation: false,
    requestId: 0,
    detailRequestId: 0,

    async fetchArticles(params) {
      const page = params.page ?? 1;
      const token = get().requestId + 1;
      set({ requestId: token, pending: true, error: null, errorStatus: null });
      try {
        const query: Record<string, unknown> = { page };
        const search = params.search?.trim();
        if (search) query.search = search;
        if (params.state === "draft" || params.state === "published") {
          query.state = params.state;
        }
        const res = await api.get<ApiEnvelope<BlogArticleListItem[]>>(
          "/admin/blog/articles",
          { params: query },
        );
        if (get().requestId !== token) return false;
        const data = unwrap(res.data);
        const meta = res.data.meta;
        const total = meta?.total ?? (Array.isArray(data) ? data.length : 0);
        // Backend default page size is 20 when meta is absent.
        const pages =
          meta?.totalPages ?? Math.max(1, Math.ceil(total / 20));
        set({
          articles: Array.isArray(data) ? data : [],
          totalPages: pages,
        });
        return true;
      } catch (err) {
        if (get().requestId !== token) return false;
        set({
          error: statusMessage(err),
          errorStatus: getHttpStatus(err) ?? null,
        });
        return false;
      } finally {
        if (get().requestId === token) set({ pending: false });
      }
    },

    async fetchDetail(id) {
      const token = get().detailRequestId + 1;
      set({
        detailRequestId: token,
        pending: true,
        error: null,
        errorStatus: null,
      });
      try {
        const res = await api.get<ApiEnvelope<BlogDetail>>(articlePath(id));
        if (get().detailRequestId !== token) return null;
        const detail = unwrap(res.data);
        set({ detail });
        return detail;
      } catch (err) {
        if (get().detailRequestId !== token) return null;
        set({
          error: statusMessage(err),
          errorStatus: getHttpStatus(err) ?? null,
        });
        return null;
      } finally {
        if (get().detailRequestId === token) set({ pending: false });
      }
    },

    async fetchAuthors() {
      // Auxiliary select data: must not drive the article table's `pending`.
      set({ error: null, errorStatus: null });
      try {
        const res = await api.get<ApiEnvelope<BlogAuthor[]>>(
          "/admin/blog/authors",
        );
        const data = unwrap(res.data);
        set({ authors: Array.isArray(data) ? data : [] });
        return true;
      } catch (err) {
        set({
          error: statusMessage(err),
          errorStatus: getHttpStatus(err) ?? null,
        });
        return false;
      }
    },

    async fetchCategories() {
      // Auxiliary select data: must not drive the article table's `pending`.
      set({ error: null, errorStatus: null });
      try {
        const res = await api.get<ApiEnvelope<BlogCategory[]>>(
          "/admin/blog/categories",
        );
        const data = unwrap(res.data);
        set({ categories: Array.isArray(data) ? data : [] });
        return true;
      } catch (err) {
        set({
          error: statusMessage(err),
          errorStatus: getHttpStatus(err) ?? null,
        });
        return false;
      }
    },

    async createArticle(values) {
      const result = await runMutation(
        () =>
          api.post<ApiEnvelope<BlogDetail>>(
            "/admin/blog/articles/create",
            toCreateArticlePayload(values),
          ),
        "مقاله ایجاد شد",
      );
      if (!result || typeof result.data?.id !== "string") return null;
      return { id: result.data.id, message: result.message };
    },

    async updateArticle(id, values) {
      const detail = get().detail;
      if (!detail || detail.id !== id) {
        set({
          error: "نسخه مقاله هنوز بارگذاری نشده است. صفحه را تازه‌سازی کنید.",
          errorStatus: null,
        });
        return null;
      }
      const result = await runMutation(
        () =>
          api.post<ApiEnvelope<unknown>>(
            `${articlePath(id)}/update`,
            toUpdateArticlePayload(values, detail.version),
          ),
        "نسخه کاری ذخیره شد",
      );
      return result?.message ?? null;
    },

    async submitRevision(id, revisionId, version) {
      return postRevisionAction(
        id,
        "submit",
        { revisionId, expectedVersion: version },
        "برای بازبینی ارسال شد",
      );
    },

    async approveRevision(id, revisionId, version) {
      return postRevisionAction(
        id,
        "approve",
        { revisionId, expectedVersion: version },
        "نسخه تأیید شد",
      );
    },

    async publishArticle(id, revisionId, version, idempotencyKey) {
      return postRevisionAction(
        id,
        "publish",
        {
          revisionId,
          expectedVersion: version,
          ...(idempotencyKey ? { idempotencyKey } : {}),
        },
        "مقاله منتشر شد",
      );
    },

    unpublishArticle(id, version, reason) {
      return runMutation(
        () =>
          api.post<ApiEnvelope<unknown>>(`${articlePath(id)}/unpublish`, {
            expectedVersion: version,
            reason,
          }),
        "انتشار مقاله لغو شد",
      ).then((result) => result?.message ?? null);
    },

    changeSlug(id, slug, version, reason) {
      return runMutation(
        () =>
          api.post<ApiEnvelope<unknown>>(`${articlePath(id)}/change-slug`, {
            slug,
            expectedVersion: version,
            reason,
          }),
        "نامک تغییر کرد",
      ).then((result) => result?.message ?? null);
    },

    async restoreRevision(id, revisionId, version) {
      return postRevisionAction(
        id,
        "restore",
        { revisionId, expectedVersion: version },
        "نسخه بازگردانی شد",
      );
    },

    async uploadAsset(file) {
      const formData = new FormData();
      formData.append("file", file);
      const result = await runMutation(
        () =>
          api.post<ApiEnvelope<BlogAsset>>(
            "/admin/blog/assets/upload",
            formData,
          ),
        "تصویر بارگذاری شد",
      );
      return result?.data ?? null;
    },

    async createAuthor(input) {
      const payload: Record<string, unknown> = {
        displayName: input.displayName,
      };
      const bio = nonEmpty(input.bio);
      if (bio) payload.bio = bio;
      const avatarAssetId = nonEmpty(input.avatarAssetId);
      if (avatarAssetId) payload.avatarAssetId = avatarAssetId;
      const result = await runMutation(
        () =>
          api.post<ApiEnvelope<BlogAuthor>>(
            "/admin/blog/authors/create",
            payload,
          ),
        "نویسنده ایجاد شد",
      );
      if (!result || typeof result.data?.id !== "string") return null;
      set((state) => ({ authors: upsertAuthor(state.authors, result.data) }));
      return { author: result.data, message: result.message };
    },

    async updateAuthor(id, input) {
      const payload: Record<string, unknown> = {};
      if (input.displayName !== undefined)
        payload.displayName = input.displayName;
      if (typeof input.bio === "string") payload.bio = input.bio;
      if (typeof input.avatarAssetId === "string" && input.avatarAssetId !== "")
        payload.avatarAssetId = input.avatarAssetId;
      if (input.isActive !== undefined) payload.isActive = input.isActive;
      const result = await runMutation(
        () =>
          api.post<ApiEnvelope<BlogAuthor>>(
            `/admin/blog/authors/${encodeURIComponent(id)}/update`,
            payload,
          ),
        "نویسنده به‌روزرسانی شد",
      );
      if (result && typeof result.data?.id === "string") {
        set((state) => ({
          authors: upsertAuthor(state.authors, result.data),
        }));
      }
      return result?.message ?? null;
    },

    async createCategory(input) {
      const payload: Record<string, unknown> = {
        name: input.name,
        slug: input.slug,
      };
      const description = nonEmpty(input.description);
      if (description) payload.description = description;
      const result = await runMutation(
        () =>
          api.post<ApiEnvelope<BlogCategory>>(
            "/admin/blog/categories/create",
            payload,
          ),
        "دسته‌بندی ایجاد شد",
      );
      if (!result || typeof result.data?.id !== "string") return null;
      set((state) => ({
        categories: upsertCategory(state.categories, result.data),
      }));
      return { category: result.data, message: result.message };
    },

    async updateCategory(id, input) {
      const payload: Record<string, unknown> = {};
      if (input.name !== undefined) payload.name = input.name;
      if (typeof input.description === "string")
        payload.description = input.description;
      if (input.state !== undefined) payload.state = input.state;
      const result = await runMutation(
        () =>
          api.post<ApiEnvelope<BlogCategory>>(
            `/admin/blog/categories/${encodeURIComponent(id)}/update`,
            payload,
          ),
        "دسته‌بندی به‌روزرسانی شد",
      );
      if (result && typeof result.data?.id === "string") {
        set((state) => ({
          categories: upsertCategory(state.categories, result.data),
        }));
      }
      return result?.message ?? null;
    },

    changeCategorySlug(id, slug, reason) {
      return runMutation(
        () =>
          api.post<ApiEnvelope<BlogCategory>>(
            `/admin/blog/categories/${encodeURIComponent(id)}/change-slug`,
            { slug, reason },
          ),
        "نامک دسته‌بندی تغییر کرد",
      ).then((result) => {
        if (result && typeof result.data?.id === "string") {
          set((state) => ({
            categories: upsertCategory(state.categories, result.data),
          }));
        }
        return result?.message ?? null;
      });
    },

    resetBlog() {
      set((state) => ({
        articles: [],
        totalPages: 0,
        pending: false,
        error: null,
        errorStatus: null,
        detail: null,
        authors: [],
        categories: [],
        pendingMutation: false,
        requestId: state.requestId + 1,
        detailRequestId: state.detailRequestId + 1,
      }));
    },
  };
});
