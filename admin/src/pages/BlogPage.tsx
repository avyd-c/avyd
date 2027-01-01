import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ChevronDown,
  Edit,
  FileText,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { toast } from "react-toastify";
import { Badge } from "@/components/Badge";
import Pagination from "@/components/Pagination";
import { BLOG_SLUG_MAX_LENGTH, BLOG_SLUG_RE } from "@/libs/blog-markdown";
import type { DsTone } from "@/libs/ds";
import { formatNumber } from "@/libs/format";
import type {
  BlogArticleListItem,
  BlogArticleState,
  BlogCategory,
} from "@/libs/blog-types";
import { useBlogStore } from "@/stores/blog-store";

const STATE_FILTER_OPTIONS = [
  { value: "all", label: "همه وضعیت‌ها" },
  { value: "draft", label: "پیش‌نویس" },
  { value: "published", label: "منتشر شده" },
] as const;

const COLUMN_COUNT = 6;

const inputClass =
  "w-full py-2 px-3 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500";
const labelClass =
  "text-sm font-medium text-stone-700 dark:text-stone-300";

function useDebouncedValue<T>(value: T, delay = 400): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return debounced;
}

function articleStateTone(state: BlogArticleState): DsTone {
  return state === "published" ? "success" : "warning";
}

function articleStateLabel(state: BlogArticleState): string {
  return state === "published" ? "منتشر شده" : "پیش‌نویس";
}

function jalaliDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("fa-IR");
}

export default function BlogPage() {
  const {
    articles,
    totalPages,
    pending,
    error,
    authors,
    categories,
    pendingMutation,
    fetchArticles,
    fetchAuthors,
    fetchCategories,
    createAuthor,
    createCategory,
    updateCategory,
  } = useBlogStore();

  const [page, setPage] = useState(1);
  const [searchTerm, setSearchTerm] = useState("");
  const debouncedSearch = useDebouncedValue(searchTerm);
  const [stateFilter, setStateFilter] = useState<
    "all" | BlogArticleState
  >("all");

  const [categoryName, setCategoryName] = useState("");
  const [categorySlug, setCategorySlug] = useState("");
  const [categoryDescription, setCategoryDescription] = useState("");
  const [categoryError, setCategoryError] = useState<string | null>(null);

  const [authorName, setAuthorName] = useState("");
  const [authorBio, setAuthorBio] = useState("");
  const [authorError, setAuthorError] = useState<string | null>(null);

  // reset to first page when filters change (UsersPage pattern)
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, stateFilter]);

  useEffect(() => {
    void fetchArticles({
      page,
      search: debouncedSearch,
      state: stateFilter,
    });
  }, [fetchArticles, page, debouncedSearch, stateFilter]);

  useEffect(() => {
    void fetchAuthors();
    void fetchCategories();
  }, [fetchAuthors, fetchCategories]);

  const handleToggleCategory = async (category: BlogCategory) => {
    const nextState: BlogArticleState =
      category.state === "published" ? "draft" : "published";
    const msg = await updateCategory(category.id, { state: nextState });
    if (msg) {
      toast.success(msg);
    } else {
      toast.error(
        useBlogStore.getState().error ?? "خطا در به‌روزرسانی دسته‌بندی",
      );
    }
  };

  const handleCreateCategory = async (e: FormEvent) => {
    e.preventDefault();
    const name = categoryName.trim();
    const slug = categorySlug.trim();
    if (!name) {
      setCategoryError("نام دسته‌بندی الزامی است");
      return;
    }
    if (!slug) {
      setCategoryError("نامک دسته‌بندی الزامی است");
      return;
    }
    if (slug.length > BLOG_SLUG_MAX_LENGTH || !BLOG_SLUG_RE.test(slug)) {
      setCategoryError(
        "نامک فقط می‌تواند شامل حروف انگلیسی کوچک، عدد و خط تیره باشد و حداکثر ۸۰ کاراکتر باشد",
      );
      return;
    }
    setCategoryError(null);
    const result = await createCategory({
      name,
      slug,
      description: categoryDescription.trim() || undefined,
    });
    if (result) {
      toast.success(result.message);
      setCategoryName("");
      setCategorySlug("");
      setCategoryDescription("");
    } else {
      setCategoryError(
        useBlogStore.getState().error ?? "خطا در ایجاد دسته‌بندی",
      );
    }
  };

  const handleCreateAuthor = async (e: FormEvent) => {
    e.preventDefault();
    const displayName = authorName.trim();
    if (!displayName) {
      setAuthorError("نام نویسنده الزامی است");
      return;
    }
    setAuthorError(null);
    const result = await createAuthor({
      displayName,
      bio: authorBio.trim() || undefined,
    });
    if (result) {
      toast.success(result.message);
      setAuthorName("");
      setAuthorBio("");
    } else {
      setAuthorError(
        useBlogStore.getState().error ?? "خطا در ایجاد نویسنده",
      );
    }
  };

  const isEmpty = !pending && articles.length === 0 && !error;

  const outlineButtonClass =
    "inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-white/5 transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed";

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-5 h-5 text-ember-500 dark:text-ember-100 shrink-0" />
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100 truncate">
              وبلاگ
            </h2>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() =>
                void fetchArticles({
                  page,
                  search: debouncedSearch,
                  state: stateFilter,
                })
              }
              disabled={pending}
              className={outlineButtonClass}
            >
              <RefreshCw size={16} />
              به‌روزرسانی
            </button>
            <Link
              to="/content/new"
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-ember-500 hover:bg-ember-600 text-white text-sm transition motion-reduce:transition-none"
            >
              <Plus size={16} />
              مقاله جدید
            </Link>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 mb-4">
          <div className="relative w-full sm:w-1/2">
            <Search
              size={18}
              className="absolute start-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
            />
            <input
              type="text"
              id="blog-search"
              aria-label="جستجو"
              placeholder="جستجو در عنوان‌ها..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full ps-10 pe-4 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-900 dark:text-stone-100"
            />
          </div>

          <div className="relative w-full sm:w-44">
            <select
              id="blog-state-filter"
              aria-label="فیلتر وضعیت انتشار"
              value={stateFilter}
              onChange={(e) =>
                setStateFilter(e.target.value as "all" | BlogArticleState)
              }
              className="w-full appearance-none py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-900 dark:text-stone-100"
            >
              {STATE_FILTER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <ChevronDown
              size={16}
              className="absolute end-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500 pointer-events-none"
            />
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-red-200 dark:border-red-500/20 bg-red-50 dark:bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300"
          >
            <div className="flex items-center gap-2 flex-1">
              <AlertTriangle size={18} className="shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() =>
                void fetchArticles({
                  page,
                  search: debouncedSearch,
                  state: stateFilter,
                })
              }
              className="inline-flex items-center gap-1 self-start sm:self-auto text-sm font-medium text-red-700 dark:text-red-300 hover:underline"
            >
              <RefreshCw size={16} />
              تلاش مجدد
            </button>
          </div>
        )}

        <div className="overflow-x-auto rounded-xl">
          <table className="w-full min-w-[760px] text-sm text-right">
            <thead className="text-xs uppercase text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-white/10">
              <tr>
                <th className="px-4 py-3">عنوان کاری</th>
                <th className="px-4 py-3">نامک</th>
                <th className="px-4 py-3">وضعیت انتشار</th>
                <th className="px-4 py-3">نسخه کاری / عمومی</th>
                <th className="px-4 py-3">تاریخ انتشار</th>
                <th className="px-4 py-3 text-center">عملیات</th>
              </tr>
            </thead>
            <tbody>
              {pending ? (
                <tr>
                  <td
                    colSpan={COLUMN_COUNT}
                    className="text-center py-6 text-stone-500 dark:text-stone-400"
                  >
                    در حال دریافت...
                  </td>
                </tr>
              ) : (
                <>
                  {articles.map((article: BlogArticleListItem) => (
                    <tr
                      key={article.id}
                      className="border-b border-stone-100 dark:border-white/5 hover:bg-stone-50 dark:hover:bg-white/5 transition-colors motion-reduce:transition-none"
                    >
                      <td className="px-4 py-3 font-medium text-stone-900 dark:text-stone-100">
                        {article.title}
                        {article.hasWorkingChanges && (
                          <span className="block text-xs font-normal text-amber-700 dark:text-amber-300">
                            تغییرات کاری ذخیره‌نشده دارد
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300">
                        <span dir="ltr" className="break-all">
                          {article.slug}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={articleStateTone(article.state)}>
                          {articleStateLabel(article.state)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300 whitespace-nowrap">
                        {formatNumber(article.workingRevisionNo)}
                        {" / "}
                        {formatNumber(article.publishedRevisionNo)}
                      </td>
                      <td className="px-4 py-3 text-stone-600 dark:text-stone-300 whitespace-nowrap">
                        {jalaliDate(article.firstPublishedAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-center gap-2">
                          <Link
                            to={`/content/${article.id}`}
                            className="p-2 rounded-lg hover:bg-ember-500/10 text-ember-600 dark:text-ember-100 transition motion-reduce:transition-none"
                            aria-label="ویرایش"
                            title="ویرایش"
                          >
                            <Edit size={18} />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {isEmpty && (
                    <tr>
                      <td
                        colSpan={COLUMN_COUNT}
                        className="text-center py-6 text-stone-500 dark:text-stone-400"
                      >
                        مقاله‌ای پیدا نشد
                      </td>
                    </tr>
                  )}
                </>
              )}
            </tbody>
          </table>

          <Pagination
            currentPage={page}
            totalPages={totalPages}
            onPageChange={(p: number) => setPage(p)}
          />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
          <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 mb-4">
            دسته‌بندی‌ها
          </h3>

          {categories.length === 0 ? (
            <p className="text-center py-4 text-sm text-stone-500 dark:text-stone-400">
              دسته‌بندی‌ای ثبت نشده است
            </p>
          ) : (
            <ul className="space-y-2 mb-4">
              {categories.map((category) => (
                <li
                  key={category.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-stone-100 dark:border-white/5 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-stone-900 dark:text-stone-100">
                      {category.name}{" "}
                      <Badge tone={articleStateTone(category.state)}>
                        {articleStateLabel(category.state)}
                      </Badge>
                    </p>
                    <p className="text-xs text-stone-500 dark:text-stone-400 break-all">
                      <span dir="ltr">{category.slug}</span>
                    </p>
                    {category.description && (
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        {category.description}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleCategory(category)}
                    disabled={pendingMutation}
                    className="shrink-0 px-3 py-1.5 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-xs text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed"
                    aria-label={
                      category.state === "published"
                        ? `پیش‌نویس کردن ${category.name}`
                        : `انتشار ${category.name}`
                    }
                  >
                    {category.state === "published"
                      ? "پیش‌نویس کردن"
                      : "انتشار"}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={(e) => void handleCreateCategory(e)} className="space-y-3">
            <div className="space-y-1">
              <label htmlFor="blog-category-name" className={labelClass}>
                نام دسته‌بندی
                <span className="text-red-500" aria-hidden="true"> *</span>
              </label>
              <input
                id="blog-category-name"
                type="text"
                value={categoryName}
                onChange={(e) => {
                  setCategoryName(e.target.value);
                  setCategoryError(null);
                }}
                placeholder="مثلاً اخبار محصول"
                className={inputClass}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="blog-category-slug" className={labelClass}>
                نامک
                <span className="text-red-500" aria-hidden="true"> *</span>
              </label>
              <input
                id="blog-category-slug"
                type="text"
                dir="ltr"
                value={categorySlug}
                onChange={(e) => {
                  setCategorySlug(e.target.value);
                  setCategoryError(null);
                }}
                placeholder="product-news"
                className={inputClass}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="blog-category-description" className={labelClass}>
                توضیحات
              </label>
              <textarea
                id="blog-category-description"
                rows={2}
                value={categoryDescription}
                onChange={(e) => setCategoryDescription(e.target.value)}
                placeholder="توضیح کوتاه دسته‌بندی (اختیاری)"
                className={inputClass}
              />
            </div>
            {categoryError && (
              <p className="text-red-500 text-sm">{categoryError}</p>
            )}
            <button
              type="submit"
              disabled={pendingMutation}
              className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-ember-500 hover:bg-ember-600 text-white text-sm transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Plus size={16} />
              افزودن دسته‌بندی
            </button>
          </form>
        </section>

        <section className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
          <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 mb-4">
            نویسندگان
          </h3>

          {authors.length === 0 ? (
            <p className="text-center py-4 text-sm text-stone-500 dark:text-stone-400">
              نویسنده‌ای ثبت نشده است
            </p>
          ) : (
            <ul className="space-y-2 mb-4">
              {authors.map((author) => (
                <li
                  key={author.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-stone-100 dark:border-white/5 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-stone-900 dark:text-stone-100">
                      {author.displayName}{" "}
                      <Badge tone={author.isActive ? "success" : "neutral"}>
                        {author.isActive ? "فعال" : "غیرفعال"}
                      </Badge>
                    </p>
                    {author.bio && (
                      <p className="text-xs text-stone-500 dark:text-stone-400 break-words">
                        {author.bio}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={(e) => void handleCreateAuthor(e)} className="space-y-3">
            <div className="space-y-1">
              <label htmlFor="blog-author-name" className={labelClass}>
                نام نویسنده
                <span className="text-red-500" aria-hidden="true"> *</span>
              </label>
              <input
                id="blog-author-name"
                type="text"
                value={authorName}
                onChange={(e) => {
                  setAuthorName(e.target.value);
                  setAuthorError(null);
                }}
                placeholder="نام نمایشی نویسنده"
                className={inputClass}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="blog-author-bio" className={labelClass}>
                معرفی کوتاه
              </label>
              <textarea
                id="blog-author-bio"
                rows={2}
                value={authorBio}
                onChange={(e) => setAuthorBio(e.target.value)}
                placeholder="معرفی کوتاه نویسنده (اختیاری)"
                className={inputClass}
              />
            </div>
            {authorError && (
              <p className="text-red-500 text-sm">{authorError}</p>
            )}
            <button
              type="submit"
              disabled={pendingMutation}
              className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-ember-500 hover:bg-ember-600 text-white text-sm transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Plus size={16} />
              افزودن نویسنده
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
