import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AlertTriangle,
  ArrowRight,
  Bold,
  Check,
  ChevronDown,
  Code,
  ImagePlus,
  Link2,
  Monitor,
  Plus,
  RefreshCw,
  Rocket,
  Send,
  Smartphone,
  Undo2,
  X,
} from "lucide-react";
import { toast } from "react-toastify";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import ConfirmDialog from "@/components/ConfirmDialog";
import MarkdownPreview, {
  blogAssetPreviewSrc,
} from "@/components/blog/MarkdownPreview";
import {
  BLOG_SLUG_MAX_LENGTH,
  BLOG_SLUG_RE,
  imageSnippet,
  insertAtCursor,
  wrapSelection,
} from "@/libs/blog-markdown";
import type { DsTone } from "@/libs/ds";
import { formatNumber } from "@/libs/format";
import type {
  BlogArticleState,
  BlogDetail,
  BlogReviewState,
  BlogRevisionSummary,
} from "@/libs/blog-types";
import {
  articleFormSchema,
  type BlogArticleInput,
  type BlogArticleValues,
} from "@/schemas/blog";
import { useBlogStore } from "@/stores/blog-store";

const EMPTY_VALUES: BlogArticleInput = {
  title: "",
  slug: "",
  excerpt: "",
  bodyMarkdown: "",
  primaryCategoryId: "",
  authorProfileId: "",
  coverAssetId: undefined,
  coverAlt: "",
  seoTitle: "",
  seoDescription: "",
  indexingPolicy: "index",
  noindexReason: "",
};

const labelClass = "text-sm font-medium text-stone-700 dark:text-stone-300";

function fieldClass(hasError: boolean): string {
  return `w-full py-2 px-3 rounded-xl border bg-white dark:bg-night-800 text-sm text-stone-900 dark:text-stone-100 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500 ${
    hasError
      ? "border-red-500"
      : "border-stone-300 dark:border-white/10"
  }`;
}

function Counter({ value, max }: { value: number; max: number }) {
  return (
    <span className="text-xs text-stone-400 dark:text-stone-500">
      {formatNumber(value)} / {formatNumber(max)}
    </span>
  );
}

function articleStateTone(state: BlogArticleState): DsTone {
  return state === "published" ? "success" : "warning";
}

function reviewStateLabel(state: BlogReviewState): string {
  if (state === "in_review") return "در حال بازبینی";
  if (state === "approved") return "تأیید شده";
  return "پیش‌نویس";
}

function reviewStateTone(state: BlogReviewState): DsTone {
  if (state === "approved") return "success";
  if (state === "in_review") return "info";
  return "warning";
}

function jalaliDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleDateString("fa-IR");
}

function formValuesFromDetail(detail: BlogDetail): BlogArticleInput {
  const rev = detail.workingRevision ?? detail.publishedRevision;
  return {
    title: rev?.title ?? "",
    slug: detail.slug ?? "",
    excerpt: rev?.excerpt ?? "",
    bodyMarkdown: rev?.bodyMarkdown ?? "",
    primaryCategoryId: rev?.primaryCategoryId ?? "",
    authorProfileId: rev?.authorProfileId ?? "",
    coverAssetId: rev?.coverAssetId ?? undefined,
    coverAlt: rev?.coverAlt ?? "",
    seoTitle: rev?.seoTitle ?? "",
    seoDescription: rev?.seoDescription ?? "",
    indexingPolicy: rev?.indexingPolicy ?? "index",
    noindexReason: rev?.noindexReason ?? "",
  };
}

function newPublishKey(): string {
  const cryptoObject = globalThis.crypto as Crypto | undefined;
  if (cryptoObject && typeof cryptoObject.randomUUID === "function") {
    return cryptoObject.randomUUID();
  }
  return `publish-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function BlogEditorPage() {
  const { id } = useParams();
  const isCreate = !id;
  const navigate = useNavigate();

  const {
    detail,
    authors,
    categories,
    pendingMutation,
    fetchDetail,
    fetchAuthors,
    fetchCategories,
    createArticle,
    updateArticle,
    submitRevision,
    approveRevision,
    publishArticle,
    unpublishArticle,
    changeSlug,
    restoreRevision,
    uploadAsset,
    createAuthor,
    createCategory,
  } = useBlogStore();

  const form = useForm<BlogArticleInput, unknown, BlogArticleValues>({
    resolver: zodResolver(articleFormSchema),
    // Seed from the cached detail when returning to the same article; the
    // effect below refetches and resets with the server's fresh copy.
    defaultValues:
      !isCreate && detail?.id === id
        ? formValuesFromDetail(detail)
        : EMPTY_VALUES,
    mode: "onChange",
  });
  const { errors } = form.formState;
  const watched = form.watch();
  const isDirty = form.formState.isDirty;
  const isSubmitting = form.formState.isSubmitting;

  const [detailLoading, setDetailLoading] = useState(!isCreate);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<"desktop" | "mobile">(
    "desktop",
  );

  const [slugDialogOpen, setSlugDialogOpen] = useState(false);
  const [newSlug, setNewSlug] = useState("");
  const [slugReason, setSlugReason] = useState("");
  const [slugError, setSlugError] = useState<string | null>(null);

  const [publishOpen, setPublishOpen] = useState(false);
  const [publishKey, setPublishKey] = useState("");

  const [unpublishOpen, setUnpublishOpen] = useState(false);
  const [unpublishReason, setUnpublishReason] = useState("");

  const [restoreTarget, setRestoreTarget] =
    useState<BlogRevisionSummary | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);

  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);

  const [inlineCategoryName, setInlineCategoryName] = useState("");
  const [inlineCategorySlug, setInlineCategorySlug] = useState("");
  const [inlineCategoryDescription, setInlineCategoryDescription] =
    useState("");
  const [inlineCategoryError, setInlineCategoryError] = useState<
    string | null
  >(null);

  const [inlineAuthorName, setInlineAuthorName] = useState("");
  const [inlineAuthorBio, setInlineAuthorBio] = useState("");
  const [inlineAuthorError, setInlineAuthorError] = useState<string | null>(
    null,
  );

  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const loadDetail = useCallback(async () => {
    if (!id) return null;
    setDetailLoading(true);
    setDetailError(null);
    const fresh = await fetchDetail(id);
    if (fresh) {
      form.reset(formValuesFromDetail(fresh));
      setConflict(false);
    } else {
      const status = useBlogStore.getState().errorStatus;
      setDetailError(
        status === 404
          ? "مقاله یافت نشد."
          : (useBlogStore.getState().error ??
              "خطا در دریافت مقاله"),
      );
    }
    setDetailLoading(false);
    return fresh;
  }, [id, fetchDetail, form]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    void fetchAuthors();
    void fetchCategories();
  }, [fetchAuthors, fetchCategories]);

  // Unsaved work must not vanish on a tab close / reload.
  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  const handleFailure = () => {
    if (useBlogStore.getState().errorStatus === 409) setConflict(true);
    toast.error(
      useBlogStore.getState().error ?? "خطا در انجام عملیات",
    );
  };

  const guardSavable = (): boolean => {
    if (isDirty) {
      toast.error(
        "ابتدا تغییرات را با «ذخیره نسخه کاری» ذخیره کنید؛ عملیات بازبینی و انتشار روی نسخه ذخیره‌شده انجام می‌شود.",
      );
      return false;
    }
    return true;
  };

  /** Workflow mutation (submit/approve/publish/…): toast + refetch on success. */
  const runWorkflow = async (
    action: () => Promise<string | null>,
  ): Promise<boolean> => {
    if (pendingMutation || !guardSavable()) return false;
    setConflict(false);
    const msg = await action();
    if (msg) {
      toast.success(msg);
      await loadDetail();
      return true;
    }
    handleFailure();
    return false;
  };

  const onSubmit = async (values: BlogArticleValues) => {
    setConflict(false);
    if (isCreate) {
      const created = await createArticle(values);
      if (created) {
        toast.success(created.message);
        navigate(`/content/${created.id}`, { replace: true });
      } else {
        handleFailure();
      }
      return;
    }
    if (!id) return;
    const msg = await updateArticle(id, values);
    if (msg) {
      toast.success(msg);
      await loadDetail();
    } else {
      handleFailure();
    }
  };

  const handleBackClick = (e: ReactMouseEvent<HTMLAnchorElement>) => {
    if (isDirty) {
      e.preventDefault();
      setLeaveOpen(true);
    }
  };

  // --- body textarea toolbar ---------------------------------------------

  const restoreSelection = (start: number, end: number) => {
    requestAnimationFrame(() => {
      const el = bodyRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(start, end);
    });
  };

  const applyWrap = (before: string, after: string) => {
    const text = String(form.getValues("bodyMarkdown") ?? "");
    const el = bodyRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? start;
    const result = wrapSelection(text, start, end, before, after);
    form.setValue("bodyMarkdown", result.text, {
      shouldDirty: true,
      shouldValidate: true,
    });
    const innerStart = start + before.length;
    restoreSelection(
      innerStart,
      end > start ? end + before.length : innerStart,
    );
  };

  const applyLink = () => {
    const text = String(form.getValues("bodyMarkdown") ?? "");
    const el = bodyRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? start;
    if (end > start) {
      const result = wrapSelection(text, start, end, "[", "](https://)");
      form.setValue("bodyMarkdown", result.text, {
        shouldDirty: true,
        shouldValidate: true,
      });
      const urlStart = start + 1 + (end - start) + 2;
      restoreSelection(urlStart, urlStart + "https://".length);
      return;
    }
    const result = insertAtCursor(text, start, end, "[متن](https://)");
    form.setValue("bodyMarkdown", result.text, {
      shouldDirty: true,
      shouldValidate: true,
    });
    restoreSelection(start + 1, start + 1 + "متن".length);
  };

  const handleBodyImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || uploadingImage) return;
    setUploadingImage(true);
    const asset = await uploadAsset(file);
    setUploadingImage(false);
    if (!asset) {
      toast.error(useBlogStore.getState().error ?? "خطا در بارگذاری تصویر");
      return;
    }
    const alt = file.name.replace(/\.[^.]+$/, "") || "تصویر";
    const text = String(form.getValues("bodyMarkdown") ?? "");
    const el = bodyRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? start;
    const result = insertAtCursor(text, start, end, imageSnippet(alt, asset.id));
    form.setValue("bodyMarkdown", result.text, {
      shouldDirty: true,
      shouldValidate: true,
    });
    restoreSelection(result.cursor, result.cursor);
  };

  const handleCoverFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || uploadingCover) return;
    setUploadingCover(true);
    const asset = await uploadAsset(file);
    setUploadingCover(false);
    if (!asset) {
      toast.error(useBlogStore.getState().error ?? "خطا در بارگذاری تصویر جلد");
      return;
    }
    form.setValue("coverAssetId", asset.id, {
      shouldDirty: true,
      shouldValidate: true,
    });
    toast.success("تصویر جلد بارگذاری شد");
  };

  // --- inline category / author creation ----------------------------------

  const handleInlineCategory = async () => {
    const name = inlineCategoryName.trim();
    const slug = inlineCategorySlug.trim();
    if (!name) {
      setInlineCategoryError("نام دسته‌بندی الزامی است");
      return;
    }
    if (!slug) {
      setInlineCategoryError("نامک دسته‌بندی الزامی است");
      return;
    }
    if (slug.length > BLOG_SLUG_MAX_LENGTH || !BLOG_SLUG_RE.test(slug)) {
      setInlineCategoryError(
        "نامک فقط می‌تواند شامل حروف انگلیسی کوچک، عدد و خط تیره باشد و حداکثر ۸۰ کاراکتر باشد",
      );
      return;
    }
    setInlineCategoryError(null);
    const result = await createCategory({
      name,
      slug,
      description: inlineCategoryDescription.trim() || undefined,
    });
    if (result) {
      toast.success(result.message);
      form.setValue("primaryCategoryId", result.category.id, {
        shouldDirty: true,
        shouldValidate: true,
      });
      setInlineCategoryName("");
      setInlineCategorySlug("");
      setInlineCategoryDescription("");
    } else {
      setInlineCategoryError(
        useBlogStore.getState().error ?? "خطا در ایجاد دسته‌بندی",
      );
    }
  };

  const handleInlineAuthor = async () => {
    const displayName = inlineAuthorName.trim();
    if (!displayName) {
      setInlineAuthorError("نام نویسنده الزامی است");
      return;
    }
    setInlineAuthorError(null);
    const result = await createAuthor({
      displayName,
      bio: inlineAuthorBio.trim() || undefined,
    });
    if (result) {
      toast.success(result.message);
      form.setValue("authorProfileId", result.author.id, {
        shouldDirty: true,
        shouldValidate: true,
      });
      setInlineAuthorName("");
      setInlineAuthorBio("");
    } else {
      setInlineAuthorError(
        useBlogStore.getState().error ?? "خطا در ایجاد نویسنده",
      );
    }
  };

  // --- workflow dialogs ----------------------------------------------------

  const working = detail?.workingRevision ?? null;

  const openPublish = () => {
    if (!guardSavable()) return;
    // One idempotency key per publish-click session: generated when the
    // confirm opens, reused if the same confirm is retried after a failure.
    setPublishKey(newPublishKey());
    setPublishOpen(true);
  };

  const confirmPublish = async () => {
    if (!detail || !working || !publishKey || pendingMutation) return;
    setConflict(false);
    const msg = await publishArticle(
      detail.id,
      working.id,
      detail.version,
      publishKey,
    );
    if (msg) {
      toast.success(msg);
      setPublishOpen(false);
      setPublishKey("");
      await loadDetail();
    } else {
      handleFailure();
    }
  };

  const confirmUnpublish = async () => {
    if (!detail || unpublishReason.trim() === "" || pendingMutation) return;
    if (!guardSavable()) {
      setUnpublishOpen(false);
      return;
    }
    setConflict(false);
    const msg = await unpublishArticle(
      detail.id,
      detail.version,
      unpublishReason.trim(),
    );
    if (msg) {
      toast.success(msg);
      setUnpublishOpen(false);
      setUnpublishReason("");
      await loadDetail();
    } else {
      handleFailure();
    }
  };

  const confirmSlugChange = async () => {
    if (!detail || pendingMutation) return;
    if (!guardSavable()) {
      setSlugDialogOpen(false);
      return;
    }
    const slug = newSlug.trim();
    if (!slug) {
      setSlugError("نامک جدید الزامی است");
      return;
    }
    if (slug.length > BLOG_SLUG_MAX_LENGTH || !BLOG_SLUG_RE.test(slug)) {
      setSlugError(
        "نامک فقط می‌تواند شامل حروف انگلیسی کوچک، عدد و خط تیره باشد و حداکثر ۸۰ کاراکتر باشد",
      );
      return;
    }
    if (slugReason.trim() === "") {
      setSlugError("دلیل تغییر نامک الزامی است");
      return;
    }
    setSlugError(null);
    setConflict(false);
    const msg = await changeSlug(
      detail.id,
      slug,
      detail.version,
      slugReason.trim(),
    );
    if (msg) {
      toast.success(msg);
      setSlugDialogOpen(false);
      setNewSlug("");
      setSlugReason("");
      await loadDetail();
    } else {
      handleFailure();
    }
  };

  const confirmRestore = async () => {
    if (!detail || !restoreTarget || pendingMutation) return;
    if (!guardSavable()) {
      setRestoreTarget(null);
      return;
    }
    setConflict(false);
    const msg = await restoreRevision(
      detail.id,
      restoreTarget.id,
      detail.version,
    );
    if (msg) {
      toast.success(msg);
      setRestoreTarget(null);
      await loadDetail();
    } else {
      handleFailure();
    }
  };

  // --- render states --------------------------------------------------------

  if (!isCreate && detailLoading && !detail) {
    return (
      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
        <p className="text-sm text-stone-500 dark:text-stone-400">
          در حال دریافت مقاله...
        </p>
      </div>
    );
  }

  if (!isCreate && !detail) {
    return (
      <div className="space-y-4">
        <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 space-y-3">
          <p className="text-sm text-red-500">
            {detailError ?? "خطا در دریافت مقاله"}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={() => void loadDetail()}>
              <RefreshCw size={16} />
              تلاش مجدد
            </Button>
            <Link
              to="/content"
              className="inline-flex items-center gap-1 px-4 py-1.5 rounded-xl border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-sm text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none"
            >
              <ArrowRight size={16} />
              بازگشت به فهرست
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const bodyField = form.register("bodyMarkdown");
  const titleLength = String(watched.title ?? "").length;
  const excerptLength = String(watched.excerpt ?? "").length;
  const seoTitleLength = String(watched.seoTitle ?? "").length;
  const seoDescriptionLength = String(watched.seoDescription ?? "").length;
  const coverAltLength = String(watched.coverAlt ?? "").length;
  const slugValue = String(watched.slug ?? "").trim();
  const finalUrl = `/blog/articles/${slugValue || "…"}`;
  const canSubmitReview = working?.reviewState === "draft";
  const canApprove = working?.reviewState === "in_review";
  const canPublish = working?.reviewState === "approved";

  const toolbarButtonClass =
    "inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-xs text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed";
  const miniAddButtonClass =
    "inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-ember-500 hover:bg-ember-600 text-white text-xs transition motion-reduce:transition-none disabled:opacity-40 disabled:cursor-not-allowed";
  const selectClass = `${fieldClass(false)} appearance-none pe-8 cursor-pointer`;

  return (
    <div className="space-y-4">
      <ConfirmDialog
        isOpen={leaveOpen}
        title="ترک صفحه؟"
        description="تغییرات ذخیره‌نشده‌ای دارید. اگر از صفحه خارج شوید، این تغییرات از بین می‌رود."
        confirmText="بله، ترک کن"
        cancelText="ماندن در صفحه"
        onConfirm={() => {
          setLeaveOpen(false);
          navigate("/content");
        }}
        onCancel={() => setLeaveOpen(false)}
      />

      <ConfirmDialog
        isOpen={publishOpen}
        title="انتشار مقاله"
        description="نسخه کاری تأییدشده به‌عنوان نسخه عمومی منتشر می‌شود و برای بازدیدکنندگان قابل مشاهده خواهد شد."
        confirmText="بله، منتشر کن"
        cancelText="لغو"
        tone="default"
        pending={pendingMutation}
        onConfirm={() => void confirmPublish()}
        onCancel={() => {
          setPublishOpen(false);
          setPublishKey("");
        }}
      />

      <ConfirmDialog
        isOpen={unpublishOpen}
        title="لغو انتشار مقاله"
        confirmText="بله، لغو انتشار کن"
        cancelText="انصراف"
        pending={pendingMutation}
        confirmDisabled={unpublishReason.trim() === ""}
        onConfirm={() => void confirmUnpublish()}
        onCancel={() => {
          setUnpublishOpen(false);
          setUnpublishReason("");
        }}
        description={
          <div className="space-y-1">
            <p>
              مقاله از دسترس عمومی خارج می‌شود. دلیل لغو انتشار را بنویسید؛
              این دلیل ثبت می‌شود.
            </p>
            <label
              htmlFor="blog-unpublish-reason"
              className="text-sm font-medium text-stone-700 dark:text-stone-300"
            >
              دلیل لغو انتشار
              <span className="text-red-500" aria-hidden="true"> *</span>
            </label>
            <textarea
              id="blog-unpublish-reason"
              aria-required="true"
              rows={3}
              value={unpublishReason}
              onChange={(e) => setUnpublishReason(e.target.value)}
              placeholder="دلیل لغو انتشار را بنویسید"
              className={fieldClass(false)}
            />
          </div>
        }
      />

      <ConfirmDialog
        isOpen={slugDialogOpen}
        title="تغییر نامک مقاله"
        confirmText="ثبت تغییر نامک"
        cancelText="انصراف"
        pending={pendingMutation}
        onConfirm={() => void confirmSlugChange()}
        onCancel={() => {
          setSlugDialogOpen(false);
          setSlugError(null);
        }}
        description={
          <div className="space-y-3">
            <p>
              نامک فعلی مقاله در نشانی عمومی آن استفاده می‌شود. پس از تغییر،
              نشانی قبلی با یک ریدایرکت دائمی (۳۰۸) مستقیم به نشانی جدید
              مقاله می‌رود.
            </p>
            <div className="space-y-1">
              <label
                htmlFor="blog-new-slug"
                className="text-sm font-medium text-stone-700 dark:text-stone-300"
              >
                نامک جدید
                <span className="text-red-500" aria-hidden="true"> *</span>
              </label>
              <input
                id="blog-new-slug"
                type="text"
                dir="ltr"
                value={newSlug}
                onChange={(e) => {
                  setNewSlug(e.target.value);
                  setSlugError(null);
                }}
                placeholder="new-slug"
                className={fieldClass(false)}
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="blog-slug-reason"
                className="text-sm font-medium text-stone-700 dark:text-stone-300"
              >
                دلیل تغییر نامک
                <span className="text-red-500" aria-hidden="true"> *</span>
              </label>
              <textarea
                id="blog-slug-reason"
                aria-required="true"
                rows={3}
                value={slugReason}
                onChange={(e) => {
                  setSlugReason(e.target.value);
                  setSlugError(null);
                }}
                placeholder="دلیل تغییر نامک را بنویسید"
                className={fieldClass(false)}
              />
            </div>
            {slugError && <p className="text-red-500 text-sm">{slugError}</p>}
          </div>
        }
      />

      <ConfirmDialog
        isOpen={restoreTarget !== null}
        title="بازگردانی نسخه"
        description={
          restoreTarget
            ? `نسخه ${formatNumber(restoreTarget.revisionNo)} به‌عنوان نسخه کاری جدید بازگردانی می‌شود. نسخه فعلی کاری پاک نمی‌شود؛ تاریخچه نسخه‌ها حفظ خواهد شد.`
            : ""
        }
        confirmText="بله، بازگردانی کن"
        cancelText="انصراف"
        tone="default"
        pending={pendingMutation}
        onConfirm={() => void confirmRestore()}
        onCancel={() => setRestoreTarget(null)}
      />

      <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-lg font-bold text-stone-900 dark:text-stone-100">
              {isCreate ? "ایجاد مقاله جدید" : "ویرایش مقاله"}
            </h2>
            {isDirty && <Badge tone="warning">تغییرات ذخیره‌نشده</Badge>}
          </div>
          <Link
            to="/content"
            onClick={handleBackClick}
            className="inline-flex items-center gap-1 text-sm text-stone-500 dark:text-stone-400 hover:text-ember-600 dark:hover:text-ember-100 transition-colors motion-reduce:transition-none"
          >
            <ArrowRight size={18} />
            بازگشت
          </Link>
        </div>
      </div>

      {conflict && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-red-200 dark:border-red-500/20 bg-red-50 dark:bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300"
        >
          <div className="flex items-center gap-2 flex-1">
            <AlertTriangle size={18} className="shrink-0" />
            <span>
              نسخه مقاله در سرور تغییر کرده است و ذخیره شما با خطای تعارض
              رد شد. متن فعلی شما حفظ شده است؛ برای ادامه، نسخه تازه سرور را
              بارگذاری کنید.
            </span>
          </div>
          <button
            type="button"
            onClick={() => void loadDetail()}
            className="inline-flex items-center gap-1 self-start sm:self-auto text-sm font-medium text-red-700 dark:text-red-300 hover:underline"
          >
            <RefreshCw size={16} />
            بارگذاری نسخه تازه سرور
          </button>
        </div>
      )}

      {detail && (
        <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
          <div className="flex flex-wrap items-center gap-2 text-sm text-stone-600 dark:text-stone-300">
            <span>وضعیت انتشار:</span>
            <Badge tone={articleStateTone(detail.state)}>
              {detail.state === "published" ? "منتشر شده" : "پیش‌نویس"}
            </Badge>
            <span className="text-stone-300 dark:text-stone-600">|</span>
            <span>نسخه کاری:</span>
            {working ? (
              <>
                <span>{`نسخه ${formatNumber(working.revisionNo)}`}</span>
                <Badge tone={reviewStateTone(working.reviewState)}>
                  {reviewStateLabel(working.reviewState)}
                </Badge>
              </>
            ) : (
              <span>نسخه کاری‌ای وجود ندارد</span>
            )}
            <span className="text-stone-300 dark:text-stone-600">|</span>
            <span>نسخه عمومی:</span>
            {detail.publishedRevision ? (
              <span>{`نسخه ${formatNumber(detail.publishedRevision.revisionNo)} منتشر شده است`}</span>
            ) : (
              <span>هنوز نسخه‌ای منتشر نشده است</span>
            )}
            {detail.workingIsPublished && (
              <Badge tone="success">
                نسخه کاری همان نسخه عمومی است
              </Badge>
            )}
          </div>
        </div>
      )}

      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-3">
          <section className="lg:col-span-2 rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 space-y-4">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="blog-title" className={labelClass}>
                  عنوان
                  <span className="text-red-500" aria-hidden="true"> *</span>
                </label>
                <Counter value={titleLength} max={200} />
              </div>
              <input
                id="blog-title"
                type="text"
                aria-required="true"
                {...form.register("title")}
                placeholder="عنوان مقاله"
                className={fieldClass(Boolean(errors.title))}
              />
              {errors.title && (
                <p className="text-red-500 text-sm">
                  {errors.title.message}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <label htmlFor="blog-slug" className={labelClass}>
                نامک
                <span className="text-red-500" aria-hidden="true"> *</span>
              </label>
              {isCreate ? (
                <>
                  <input
                    id="blog-slug"
                    type="text"
                    dir="ltr"
                    aria-required="true"
                    {...form.register("slug")}
                    placeholder="my-article"
                    className={fieldClass(Boolean(errors.slug))}
                  />
                  {errors.slug && (
                    <p className="text-red-500 text-sm">
                      {errors.slug.message}
                    </p>
                  )}
                </>
              ) : (
                <div className="flex items-center gap-2">
                  <input
                    id="blog-slug"
                    type="text"
                    dir="ltr"
                    readOnly
                    {...form.register("slug")}
                    className={`${fieldClass(false)} bg-stone-50 dark:bg-white/5`}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setNewSlug(detail?.slug ?? "");
                      setSlugReason("");
                      setSlugError(null);
                      setSlugDialogOpen(true);
                    }}
                  >
                    <Link2 size={16} />
                    تغییر نامک
                  </Button>
                </div>
              )}
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="blog-excerpt" className={labelClass}>
                  خلاصه
                  <span className="text-red-500" aria-hidden="true"> *</span>
                </label>
                <Counter value={excerptLength} max={500} />
              </div>
              <textarea
                id="blog-excerpt"
                rows={3}
                aria-required="true"
                {...form.register("excerpt")}
                placeholder="خلاصه کوتاه مقاله برای فهرست و موتورهای جستجو"
                className={fieldClass(Boolean(errors.excerpt))}
              />
              {errors.excerpt && (
                <p className="text-red-500 text-sm">
                  {errors.excerpt.message}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="blog-body" className={labelClass}>
                  متن مقاله (مارک‌داون)
                  <span className="text-red-500" aria-hidden="true"> *</span>
                </label>
                <Counter
                  value={String(watched.bodyMarkdown ?? "").length}
                  max={200000}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => applyWrap("**", "**")}
                  disabled={pendingMutation}
                  className={toolbarButtonClass}
                  aria-label="درج بولد"
                  title="بولد"
                >
                  <Bold size={14} />
                  بولد
                </button>
                <button
                  type="button"
                  onClick={applyLink}
                  disabled={pendingMutation}
                  className={toolbarButtonClass}
                  aria-label="درج لینک"
                  title="لینک"
                >
                  <Link2 size={14} />
                  لینک
                </button>
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  disabled={pendingMutation || uploadingImage}
                  className={toolbarButtonClass}
                  aria-label="درج تصویر"
                  title="تصویر"
                >
                  <ImagePlus size={14} />
                  {uploadingImage ? "در حال بارگذاری..." : "تصویر"}
                </button>
                <button
                  type="button"
                  onClick={() => applyWrap("`", "`")}
                  disabled={pendingMutation}
                  className={toolbarButtonClass}
                  aria-label="درج کد درون‌خطی"
                  title="کد"
                >
                  <Code size={14} />
                  کد
                </button>
              </div>
              <label htmlFor="blog-body-image" className="sr-only">
                انتخاب تصویر برای درج در متن
              </label>
              <input
                ref={imageInputRef}
                id="blog-body-image"
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handleBodyImage(e)}
              />
              <textarea
                id="blog-body"
                rows={18}
                aria-required="true"
                {...bodyField}
                ref={(el) => {
                  bodyField.ref(el);
                  bodyRef.current = el;
                }}
                placeholder="متن مقاله را با مارک‌داون بنویسید..."
                className={`${fieldClass(Boolean(errors.bodyMarkdown))} min-h-[420px] leading-7`}
              />
              {errors.bodyMarkdown && (
                <p className="text-red-500 text-sm">
                  {errors.bodyMarkdown.message}
                </p>
              )}
            </div>
          </section>

          <aside className="space-y-4">
            <section className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 space-y-4">
              <div className="space-y-1">
                <label htmlFor="blog-category" className={labelClass}>
                  دسته‌بندی
                  <span className="text-red-500" aria-hidden="true"> *</span>
                </label>
                <div className="relative">
                  <select
                    id="blog-category"
                    aria-required="true"
                    {...form.register("primaryCategoryId")}
                    className={selectClass}
                  >
                    <option value="">انتخاب دسته‌بندی</option>
                    {categories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                        {category.state === "draft"
                          ? " (پیش‌نویس)"
                          : ""}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={16}
                    className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
                  />
                </div>
                {errors.primaryCategoryId && (
                  <p className="text-red-500 text-sm">
                    {errors.primaryCategoryId.message}
                  </p>
                )}
              </div>

              <div className="space-y-2 rounded-xl border border-stone-100 dark:border-white/10 p-3">
                <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
                  دسته‌بندی جدید
                </p>
                <input
                  type="text"
                  value={inlineCategoryName}
                  onChange={(e) => {
                    setInlineCategoryName(e.target.value);
                    setInlineCategoryError(null);
                  }}
                  placeholder="نام دسته‌بندی"
                  aria-label="نام دسته‌بندی جدید"
                  className={fieldClass(false)}
                />
                <input
                  type="text"
                  dir="ltr"
                  value={inlineCategorySlug}
                  onChange={(e) => {
                    setInlineCategorySlug(e.target.value);
                    setInlineCategoryError(null);
                  }}
                  placeholder="slug"
                  aria-label="نامک دسته‌بندی جدید"
                  className={fieldClass(false)}
                />
                <input
                  type="text"
                  value={inlineCategoryDescription}
                  onChange={(e) =>
                    setInlineCategoryDescription(e.target.value)
                  }
                  placeholder="توضیحات (اختیاری)"
                  aria-label="توضیحات دسته‌بندی جدید"
                  className={fieldClass(false)}
                />
                {inlineCategoryError && (
                  <p className="text-red-500 text-sm">
                    {inlineCategoryError}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => void handleInlineCategory()}
                  disabled={pendingMutation}
                  className={miniAddButtonClass}
                >
                  <Plus size={14} />
                  افزودن دسته‌بندی
                </button>
              </div>

              <div className="space-y-1">
                <label htmlFor="blog-author" className={labelClass}>
                  نویسنده
                  <span className="text-red-500" aria-hidden="true"> *</span>
                </label>
                <div className="relative">
                  <select
                    id="blog-author"
                    aria-required="true"
                    {...form.register("authorProfileId")}
                    className={selectClass}
                  >
                    <option value="">انتخاب نویسنده</option>
                    {authors.map((author) => (
                      <option key={author.id} value={author.id}>
                        {author.displayName}
                        {author.isActive ? "" : " (غیرفعال)"}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={16}
                    className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
                  />
                </div>
                {errors.authorProfileId && (
                  <p className="text-red-500 text-sm">
                    {errors.authorProfileId.message}
                  </p>
                )}
              </div>

              <div className="space-y-2 rounded-xl border border-stone-100 dark:border-white/10 p-3">
                <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
                  نویسنده جدید
                </p>
                <input
                  type="text"
                  value={inlineAuthorName}
                  onChange={(e) => {
                    setInlineAuthorName(e.target.value);
                    setInlineAuthorError(null);
                  }}
                  placeholder="نام نمایشی نویسنده"
                  aria-label="نام نویسنده جدید"
                  className={fieldClass(false)}
                />
                <input
                  type="text"
                  value={inlineAuthorBio}
                  onChange={(e) => {
                    setInlineAuthorBio(e.target.value);
                    setInlineAuthorError(null);
                  }}
                  placeholder="معرفی کوتاه (اختیاری)"
                  aria-label="معرفی نویسنده جدید"
                  className={fieldClass(false)}
                />
                {inlineAuthorError && (
                  <p className="text-red-500 text-sm">
                    {inlineAuthorError}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => void handleInlineAuthor()}
                  disabled={pendingMutation}
                  className={miniAddButtonClass}
                >
                  <Plus size={14} />
                  افزودن نویسنده
                </button>
              </div>
            </section>

            <section className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 space-y-4">
              <div className="space-y-1">
                <span className={labelClass}>تصویر جلد</span>
                {watched.coverAssetId ? (
                  <div className="space-y-2">
                    <img
                      src={blogAssetPreviewSrc(String(watched.coverAssetId))}
                      alt={String(watched.coverAlt ?? "")}
                      className="w-full rounded-xl border border-stone-200 dark:border-white/10 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        form.setValue("coverAssetId", "", {
                          shouldDirty: true,
                          shouldValidate: true,
                        })
                      }
                      className="inline-flex items-center gap-1 text-xs text-red-600 dark:text-red-300 hover:underline"
                    >
                      <X size={14} />
                      حذف تصویر جلد
                    </button>
                  </div>
                ) : null}
                <input
                  id="blog-cover-file"
                  type="file"
                  accept="image/*"
                  disabled={uploadingCover || pendingMutation}
                  onChange={(e) => void handleCoverFile(e)}
                  className="w-full text-sm text-stone-600 dark:text-stone-300 file:me-2 file:rounded-lg file:border-0 file:bg-ember-500 file:hover:bg-ember-600 file:px-3 file:py-1.5 file:text-sm file:text-white disabled:opacity-40"
                />
                {uploadingCover && (
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    در حال بارگذاری تصویر جلد...
                  </p>
                )}
                {errors.coverAssetId && (
                  <p className="text-red-500 text-sm">
                    {errors.coverAssetId.message}
                  </p>
                )}
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="blog-cover-alt" className={labelClass}>
                    متن جایگزین تصویر جلد
                  </label>
                  <Counter value={coverAltLength} max={300} />
                </div>
                <input
                  id="blog-cover-alt"
                  type="text"
                  {...form.register("coverAlt")}
                  placeholder="توضیح تصویر برای دسترس‌پذیری"
                  className={fieldClass(Boolean(errors.coverAlt))}
                />
                {errors.coverAlt && (
                  <p className="text-red-500 text-sm">
                    {errors.coverAlt.message}
                  </p>
                )}
              </div>
            </section>

            <section className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 space-y-4">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="blog-seo-title" className={labelClass}>
                    عنوان سئو
                  </label>
                  <Counter value={seoTitleLength} max={200} />
                </div>
                <input
                  id="blog-seo-title"
                  type="text"
                  {...form.register("seoTitle")}
                  placeholder="عنوان نمایش در نتایج جستجو (اختیاری)"
                  className={fieldClass(Boolean(errors.seoTitle))}
                />
                {errors.seoTitle && (
                  <p className="text-red-500 text-sm">
                    {errors.seoTitle.message}
                  </p>
                )}
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="blog-seo-description"
                    className={labelClass}
                  >
                    توضیحات سئو
                  </label>
                  <Counter value={seoDescriptionLength} max={500} />
                </div>
                <textarea
                  id="blog-seo-description"
                  rows={3}
                  {...form.register("seoDescription")}
                  placeholder="توضیح نمایش در نتایج جستجو (اختیاری)"
                  className={fieldClass(Boolean(errors.seoDescription))}
                />
                {errors.seoDescription && (
                  <p className="text-red-500 text-sm">
                    {errors.seoDescription.message}
                  </p>
                )}
              </div>

              <div className="space-y-1">
                <label htmlFor="blog-indexing" className={labelClass}>
                  نمایه‌سازی
                </label>
                <div className="relative">
                  <select
                    id="blog-indexing"
                    {...form.register("indexingPolicy")}
                    className={selectClass}
                  >
                    <option value="index">ایندکس شود</option>
                    <option value="noindex">عدم نمایه‌سازی (noindex)</option>
                  </select>
                  <ChevronDown
                    size={16}
                    className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
                  />
                </div>
                {errors.indexingPolicy && (
                  <p className="text-red-500 text-sm">
                    {errors.indexingPolicy.message}
                  </p>
                )}
              </div>

              {watched.indexingPolicy === "noindex" && (
                <div className="space-y-1">
                  <label
                    htmlFor="blog-noindex-reason"
                    className={labelClass}
                  >
                    دلیل عدم نمایه‌سازی
                    <span className="text-red-500" aria-hidden="true">
                      {" "}
                      *
                    </span>
                  </label>
                  <textarea
                    id="blog-noindex-reason"
                    rows={3}
                    aria-required="true"
                    {...form.register("noindexReason")}
                    placeholder="این مقاله نباید در نتایج جستجو نمایش داده شود چون..."
                    className={fieldClass(Boolean(errors.noindexReason))}
                  />
                  {errors.noindexReason && (
                    <p className="text-red-500 text-sm">
                      {errors.noindexReason.message}
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-1">
                <span className={labelClass}>نشانی نهایی مقاله</span>
                <p
                  dir="ltr"
                  className="rounded-xl border border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-white/5 px-3 py-2 text-left text-xs text-stone-600 dark:text-stone-300 break-all"
                >
                  {finalUrl}
                </p>
              </div>
            </section>
          </aside>
        </div>

        <section className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6">
          <div className="flex flex-wrap gap-3">
            <Button
              type="submit"
              disabled={pendingMutation || isSubmitting}
            >
              {isSubmitting || pendingMutation
                ? "در حال ذخیره..."
                : isCreate
                  ? "ایجاد مقاله"
                  : "ذخیره نسخه کاری"}
            </Button>

            {!isCreate && detail && working && (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={pendingMutation || !canSubmitReview}
                  title={
                    canSubmitReview
                      ? "ارسال نسخه کاری برای بازبینی"
                      : "فقط نسخه کاری در وضعیت پیش‌نویس قابل ارسال است"
                  }
                  onClick={() =>
                    void runWorkflow(() =>
                      submitRevision(detail.id, working.id, detail.version),
                    )
                  }
                >
                  <Send size={16} />
                  ارسال برای بازبینی
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={pendingMutation || !canApprove}
                  title={
                    canApprove
                      ? "تأیید نسخه کاری"
                      : "فقط نسخه در حال بازبینی قابل تأیید است"
                  }
                  onClick={() =>
                    void runWorkflow(() =>
                      approveRevision(detail.id, working.id, detail.version),
                    )
                  }
                >
                  <Check size={16} />
                  تأیید
                </Button>
                <Button
                  type="button"
                  disabled={pendingMutation || !canPublish}
                  title={
                    canPublish
                      ? "انتشار نسخه کاری تأییدشده"
                      : "انتشار فقط پس از تأیید نسخه کاری ممکن است"
                  }
                  onClick={openPublish}
                >
                  <Rocket size={16} />
                  انتشار
                </Button>
                {detail.state === "published" && (
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={pendingMutation}
                    onClick={() => {
                      setUnpublishReason("");
                      setUnpublishOpen(true);
                    }}
                  >
                    <Undo2 size={16} />
                    لغو انتشار
                  </Button>
                )}
              </>
            )}
          </div>
          {!isCreate && working && !canPublish && (
            <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">
              انتشار زمانی فعال می‌شود که نسخه کاری تأیید شده باشد.
            </p>
          )}
        </section>
      </form>

      <section className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
            پیش‌نمایش
          </h3>
          <div className="flex gap-2" role="group" aria-label="اندازه پیش‌نمایش">
            <button
              type="button"
              aria-pressed={previewDevice === "desktop"}
              onClick={() => setPreviewDevice("desktop")}
              className={
                previewDevice === "desktop"
                  ? "inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-ember-500 text-white text-xs transition motion-reduce:transition-none"
                  : "inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-xs text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none"
              }
            >
              <Monitor size={14} />
              دسکتاپ
            </button>
            <button
              type="button"
              aria-pressed={previewDevice === "mobile"}
              onClick={() => setPreviewDevice("mobile")}
              className={
                previewDevice === "mobile"
                  ? "inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-ember-500 text-white text-xs transition motion-reduce:transition-none"
                  : "inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-xs text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none"
              }
            >
              <Smartphone size={14} />
              موبایل
            </button>
          </div>
        </div>

        <div
          style={{
            maxWidth: previewDevice === "mobile" ? "375px" : "100%",
          }}
          className="mx-auto w-full rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 p-4 space-y-3 transition-[max-width] motion-reduce:transition-none"
        >
          {watched.coverAssetId && (
            <img
              src={blogAssetPreviewSrc(String(watched.coverAssetId))}
              alt={String(watched.coverAlt ?? "")}
              className="w-full rounded-xl border border-stone-200 dark:border-white/10 object-cover"
            />
          )}
          <h1 className="text-2xl font-bold text-stone-900 dark:text-stone-100">
            {String(watched.title ?? "") || "عنوان مقاله"}
          </h1>
          <MarkdownPreview markdown={String(watched.bodyMarkdown ?? "")} />
        </div>
      </section>

      {detail && (
        <section className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6 space-y-3">
          <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
            تاریخچه نسخه‌ها
          </h3>
          {detail.revisions.length === 0 ? (
            <p className="text-sm text-stone-500 dark:text-stone-400">
              نسخه‌ای ثبت نشده است.
            </p>
          ) : (
            <ul className="space-y-2">
              {detail.revisions.map((revision) => {
                const isWorking = working?.id === revision.id;
                const isPublished =
                  detail.publishedRevision?.id === revision.id;
                return (
                  <li
                    key={revision.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-100 dark:border-white/5 px-3 py-2"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-stone-900 dark:text-stone-100">
                        {`نسخه ${formatNumber(revision.revisionNo)}`}
                        <Badge tone={reviewStateTone(revision.reviewState)}>
                          {reviewStateLabel(revision.reviewState)}
                        </Badge>
                        {isWorking && (
                          <Badge tone="info">نسخه کاری</Badge>
                        )}
                        {isPublished && (
                          <Badge tone="success">نسخه عمومی</Badge>
                        )}
                      </p>
                      <p className="text-xs text-stone-500 dark:text-stone-400 truncate">
                        {revision.title}
                      </p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        {`ایجاد در ${jalaliDate(revision.createdAt)}`}
                        {revision.approvedAt
                          ? ` · تأیید در ${jalaliDate(revision.approvedAt)}`
                          : ""}
                      </p>
                    </div>
                    {!isWorking && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={pendingMutation}
                        onClick={() => setRestoreTarget(revision)}
                      >
                        <Undo2 size={14} />
                        بازگردانی
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
