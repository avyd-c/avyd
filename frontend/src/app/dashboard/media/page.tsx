"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  CheckSquare,
  FileImage,
  HardDrive,
  ImagePlus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import Image from "next/image";
import { UploadedImage } from "@/components/media/UploadedImage";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  bulkDeleteMedia,
  deleteMedia,
  getMediaList,
  getMediaStats,
  uploadMedia,
} from "@/store/media/action";
import type { MediaView } from "@/store/media/mediaSlice";
import { getUploadUrl } from "@/libs/menu-image";
import { validateImageFile } from "@/libs/image-validation";
import { formatNumber } from "@/libs/price";
import { cn } from "@/libs/utils";
import { notifySuccess, notifyError } from "@/libs/toast";
import { getApiMessage } from "@/libs/api-errors";
import {
  buildMediaListQuery,
  formatByteSize,
  remainingStorageBytes,
  resolveTotalBytes,
  storageGate,
  sumMediaBytes,
} from "@/features/media/library";
import { usageRatio } from "@/store/subscription/format";
import ConfirmDialog from "@/components/ConfirmDialog";
import { Button } from "@/components/Button";
import Modal from "@/components/Modal";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import { Card } from "@/components/Card";
import Pagination from "@/components/dashboard/Pagination";

const PAGE_SIZE = 20;

interface MediaCardProps {
  item: MediaView;
  selectionMode: boolean;
  selected: boolean;
  onToggle: () => void;
  onPreview: () => void;
  onDelete: () => void;
}

/**
 * One library tile. In normal mode the thumbnail opens the preview and the
 * row keeps its delete button. In selection mode the whole tile is a single
 * button (`aria-pressed`) so a tap toggles selection instead of previewing —
 * no nested interactive elements, and a 36px check indicator in the corner.
 */
function MediaCard({
  item,
  selectionMode,
  selected,
  onToggle,
  onPreview,
  onDelete,
}: MediaCardProps) {
  const isImage = item.mimetype.startsWith("image/");

  const thumbnail =
    isImage && item.path ? (
      <UploadedImage
        path={item.path}
        variant="thumb"
        alt={item.filename}
        width={400}
        height={300}
        className="h-24 sm:h-32 w-full object-cover"
      />
    ) : (
      <span className="h-24 sm:h-32 w-full grid place-items-center bg-stone-100 dark:bg-white/5 text-stone-400 dark:text-stone-500">
        <FileImage size={24} />
      </span>
    );

  const body = (
    <span className="block min-w-0 p-2 sm:p-3 text-right">
      <span
        dir="ltr"
        className="block truncate text-xs sm:text-sm font-medium text-stone-900 dark:text-stone-100 text-left"
      >
        {item.filename}
      </span>
      <span className="block truncate text-xs text-stone-500 dark:text-stone-400">
        <span dir="ltr">{item.mimetype}</span>
      </span>
      <span className="mt-2 flex items-center justify-between gap-2">
        <span className="text-xs text-stone-500 dark:text-stone-400 min-w-0 flex-1 truncate">
          {isImage && item.width != null && item.height != null ? (
            <>
              <span dir="ltr">
                {formatNumber(item.width)}×{formatNumber(item.height)}
              </span>{" "}
              ·{" "}
            </>
          ) : null}
          {formatByteSize(item.size)}
        </span>
        {!selectionMode && (
          <button
            type="button"
            onClick={onDelete}
            aria-label="حذف فایل"
            title="حذف"
            className="w-9 h-9 grid place-items-center rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer shrink-0"
          >
            <Trash2 size={16} />
          </button>
        )}
      </span>
    </span>
  );

  if (selectionMode) {
    return (
      <button
        type="button"
        aria-pressed={selected}
        onClick={onToggle}
        className={cn(
          "relative block w-full min-w-0 text-right rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm overflow-hidden cursor-pointer transition motion-reduce:transition-none",
          selected && "ring-2 ring-ember-500"
        )}
      >
        {thumbnail}
        <span
          aria-hidden="true"
          className={cn(
            "absolute top-2 end-2 w-9 h-9 grid place-items-center rounded-full border transition motion-reduce:transition-none",
            selected
              ? "bg-ember-500 text-white border-ember-500"
              : "bg-white/90 dark:bg-night-800/90 text-transparent border-stone-300 dark:border-white/20"
          )}
        >
          <Check size={16} />
        </span>
        {body}
      </button>
    );
  }

  return (
    <div className="min-w-0 rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm overflow-hidden">
      {isImage && item.path ? (
        <button
          type="button"
          onClick={onPreview}
          aria-label={`پیش‌نمایش ${item.filename}`}
          title="پیش‌نمایش"
          className="block w-full cursor-pointer"
        >
          {thumbnail}
        </button>
      ) : (
        thumbnail
      )}
      {body}
    </div>
  );
}

export default function MediaLibraryPage() {
  const dispatch = useAppDispatch();
  const { items, total, pending, stats, uploadPending, error } = useAppSelector(
    (state) => state.media
  );

  type PageState = "loading" | "ready" | "error";

  const [currentPage, setCurrentPage] = useState(1);
  const [pageState, setPageState] = useState<PageState>("loading");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [preview, setPreview] = useState<MediaView | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // The confirm dialog stays mounted until the request settles, so a fast
  // second click would post the same batch twice. A ref rejects it before the
  // async state updates.
  const bulkDeletingRef = useRef(false);

  useEffect(() => {
    const handle = setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 300);
    return () => clearTimeout(handle);
  }, [search]);

  const itemsEmptyRef = useRef(true);
  itemsEmptyRef.current = items.length === 0;

  const load = useCallback(() => {
    if (itemsEmptyRef.current) setPageState("loading");
    dispatch(
      getMediaList(
        buildMediaListQuery({
          page: currentPage,
          limit: PAGE_SIZE,
          search: debouncedSearch,
        }),
      ),
    )
      .unwrap()
      .then(() => setPageState("ready"))
      .catch(() => {
        if (itemsEmptyRef.current) setPageState("error");
      });
  }, [dispatch, currentPage, debouncedSearch]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    dispatch(getMediaStats());
  }, [dispatch]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageBytes = sumMediaBytes(items);
  const totalBytes = resolveTotalBytes(stats, pageBytes);
  const fileCount = stats?.count ?? total;
  const limit = stats?.limitBytes ?? null;
  const ratio = usageRatio(totalBytes, limit);
  /*
    `stats?.limitBytes` keeps the three states apart: `undefined` = no stats
    reading yet (uploads stay enabled; a missing stats route must not lock the
    library forever), `null` = unlimited, `0` = storage not in the plan. Only a
    zero cap or a reached cap blocks the upload.
  */
  const storage = storageGate(totalBytes, stats?.limitBytes);
  const storageBlocked = storage === "not-in-plan" || storage === "full";
  const remaining = remainingStorageBytes(totalBytes, stats?.limitBytes);
  const allSelected =
    items.length > 0 && items.every((item) => selectedIds.has(item.id));

  /**
   * Fill colour from the same thresholds the contract sets: espresso normally,
   * amber from 80%, red at the cap. `usageRatio` already clamps to 0-100.
   */
  const fillClass =
    ratio !== null && ratio >= 100
      ? "bg-red-600"
      : ratio !== null && ratio >= 80
        ? "bg-amber-500"
        : "bg-ember-500";

  const exitSelection = () => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  };

  const handleSearchChange = (value: string) => {
    setSearch(value);
    setCurrentPage(1);
    setSelectedIds(new Set());
  };

  const handlePageChange = (page: number) => {
    setCurrentPage(page);
    setSelectedIds(new Set());
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelectedIds(
      allSelected
        ? new Set<string>()
        : new Set<string>(items.map((item) => item.id))
    );
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (storageBlocked) {
      notifyError(
        storage === "not-in-plan"
          ? "فضای ذخیره‌سازی در پلن شما نیست؛ برای آپلود، پلن اشتراک را ارتقا دهید."
          : "فضای ذخیره‌سازی پر شده است؛ ابتدا فایل‌های بلااستفاده را حذف کنید یا پلن را ارتقا دهید."
      );
      return;
    }
    if (remaining !== null && file.size > remaining) {
      notifyError(
        `حجم فایل (${formatByteSize(file.size)}) از فضای باقی‌مانده (${formatByteSize(remaining)}) بیشتر است.`
      );
      return;
    }
    const problem = await validateImageFile(file);
    if (problem) {
      notifyError(problem.message);
      return;
    }
    try {
      const res = await dispatch(uploadMedia({ file })).unwrap();
      notifySuccess(res.message, "فایل آپلود شد");
      dispatch(
        getMediaList(
          buildMediaListQuery({
            page: currentPage,
            limit: PAGE_SIZE,
            search: debouncedSearch,
          }),
        ),
      );
      dispatch(getMediaStats());
    } catch (err) {
      notifyError(err);
    }
  };

  const confirmDelete = () => {
    if (!deleteId) return;
    dispatch(deleteMedia(deleteId))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "فایل حذف شد");
        dispatch(
          getMediaList(
            buildMediaListQuery({
              page: currentPage,
              limit: PAGE_SIZE,
              search: debouncedSearch,
            }),
          ),
        );
        dispatch(getMediaStats());
      })
      .catch((err) => notifyError(err))
      .finally(() => setDeleteId(null));
  };

  const confirmBulkDelete = () => {
    const ids = [...selectedIds];
    if (ids.length === 0) {
      setBulkConfirmOpen(false);
      return;
    }
    if (bulkDeletingRef.current) return;
    bulkDeletingRef.current = true;

    const wholePage =
      items.length > 0 &&
      items.every((item) => selectedIds.has(item.id));

    dispatch(bulkDeleteMedia(ids))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message);
        exitSelection();
        // The server answers all-or-nothing, so the page can be empty now.
        // Step back a page instead of refetching a hole, then refresh stats.
        if (wholePage && currentPage > 1) {
          setCurrentPage(currentPage - 1);
        } else {
          dispatch(
          getMediaList(
            buildMediaListQuery({
              page: currentPage,
              limit: PAGE_SIZE,
              search: debouncedSearch,
            }),
          ),
        );
        }
        dispatch(getMediaStats());
      })
      .catch((err) => notifyError(err))
      .finally(() => {
        bulkDeletingRef.current = false;
        setBulkConfirmOpen(false);
      });
  };

  return (
    <>
      <ConfirmDialog
        isOpen={!!deleteId}
        title="حذف فایل"
        description="این فایل برای همیشه حذف می‌شود. اگر فایل در منو، آیتم، دسته‌بندی یا لوگو استفاده شده باشد، به دلیل وابستگی (خطای ۴۰۹) حذف انجام نمی‌شود. ادامه می‌دهید؟"
        confirmText="بله، حذف کن"
        cancelText="لغو"
        onConfirm={confirmDelete}
        onCancel={() => setDeleteId(null)}
      />

      <ConfirmDialog
        isOpen={bulkConfirmOpen}
        title="حذف فایل‌های انتخاب‌شده"
        description={`${formatNumber(
          selectedIds.size
        )} فایل انتخاب شده است. اگر یکی از این فایل‌ها در منو، آیتم، دسته‌بندی یا لوگو استفاده شده باشد، به دلیل وابستگی (خطای ۴۰۹) هیچ‌کدام حذف نمی‌شوند. این عملیات غیرقابل بازگشت است. ادامه می‌دهید؟`}
        confirmText="بله، حذف کن"
        cancelText="لغو"
        onConfirm={confirmBulkDelete}
        onCancel={() => setBulkConfirmOpen(false)}
      />

      <Modal
        isOpen={!!preview}
        onClose={() => setPreview(null)}
        title="پیش‌نمایش فایل"
        maxWidth="max-w-lg"
      >
        {preview && (
          <div className="space-y-3">
            {preview.mimetype.startsWith("image/") && preview.path ? (
              <Image
                src={getUploadUrl(preview.path)}
                alt={preview.filename}
                width={800}
                height={600}
                // Backend bytes: the Next optimizer refetches relative srcs
                // internally, and this server has no /api route — unoptimized
                // so the browser fetches /api/uploads/* straight from Nginx.
                unoptimized
                className="w-full max-h-[60vh] object-contain rounded-lg bg-stone-100 dark:bg-white/5"
              />
            ) : (
              <span className="w-full h-48 grid place-items-center rounded-lg bg-stone-100 dark:bg-white/5 text-stone-400 dark:text-stone-500">
                <FileImage size={32} />
              </span>
            )}
            <p
              dir="ltr"
              className="truncate text-sm font-medium text-stone-900 dark:text-stone-100 text-left"
            >
              {preview.filename}
            </p>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              <span dir="ltr">{preview.mimetype}</span>
              {" · "}
              {formatByteSize(preview.size)}
              {preview.mimetype.startsWith("image/") &&
              preview.width != null &&
              preview.height != null ? (
                <>
                  {" · "}
                  <span dir="ltr">
                    {formatNumber(preview.width)}×{formatNumber(preview.height)}
                  </span>
                </>
              ) : null}
            </p>
          </div>
        )}
      </Modal>

      <div className="space-y-6">
        {/* Storage summary — one compact card so the phone header stays short */}
        <Card padded={false} className="p-4 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-xl bg-ember-500/10 dark:bg-ember-500/20 text-ember-600 dark:text-ember-200 grid place-items-center shrink-0">
                <HardDrive size={20} />
              </span>
              <div className="min-w-0">
                <p className="text-sm text-stone-500 dark:text-stone-400">
                  فضای ذخیره‌سازی
                </p>
                <p className="text-2xl font-bold text-stone-900 dark:text-stone-100 truncate">
                  {formatByteSize(totalBytes)}
                </p>
              </div>
            </div>
            <span className="text-xs text-stone-500 dark:text-stone-400 shrink-0">
              {formatNumber(fileCount)} فایل
            </span>
          </div>

          <div className="mt-3 space-y-1.5">
            {ratio !== null ? (
              <>
                <div className="w-full h-2 bg-stone-200 dark:bg-white/10 rounded-full">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all duration-1000 motion-reduce:transition-none",
                      fillClass
                    )}
                    style={{ width: `${ratio}%` }}
                  />
                </div>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  {formatNumber(ratio)}٪ از {formatByteSize(limit ?? 0)}
                </p>
              </>
            ) : (
              <p className="text-xs text-stone-500 dark:text-stone-400">
                {stats === null
                  ? pending
                    ? "در حال محاسبه…"
                    : "حجم کل نامشخص است"
                  : limit === 0
                    ? "فضای ذخیره‌سازی در پلن شما نیست"
                    : "نامحدود"}
              </p>
            )}
            {storage === "full" && (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                فضای ذخیره‌سازی پر شده است؛ برای آپلود، فایل‌های بلااستفاده را
                حذف کنید یا پلن را ارتقا دهید.
              </p>
            )}
            {storage === "available" && remaining !== null && (
              <p className="text-xs text-stone-500 dark:text-stone-400">
                باقی‌مانده: {formatByteSize(remaining)}
              </p>
            )}
          </div>
        </Card>

        {/* Grid */}
        <Card padded={false} className="p-3 sm:p-6">
          <div className="flex flex-col gap-4 mb-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 flex-wrap">
              <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
                <ImagePlus
                  size={20}
                  className="text-ember-600 dark:text-ember-200"
                />
                کتابخانه رسانه
              </h1>
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-wrap w-full sm:w-auto">
                <div className="relative w-full sm:w-64">
                  <input
                    value={search}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    placeholder="جست‌وجو در نام یا نوع فایل..."
                    aria-label="جست‌وجو در رسانه"
                    className="w-full pl-4 pr-10 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500"
                  />
                  <Search
                    size={18}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  className="w-full sm:w-auto"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadPending || storageBlocked}
                  title={
                    storageBlocked
                      ? "فضای ذخیره‌سازی کافی نیست"
                      : undefined
                  }
                >
                  <Upload size={16} className="ms-1" />
                  {uploadPending ? "لطفا صبر کنید..." : "آپلود تصویر"}
                </Button>
                {items.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-full sm:w-auto"
                    aria-pressed={selectionMode}
                    onClick={() => {
                      if (selectionMode) {
                        exitSelection();
                      } else {
                        setSelectedIds(new Set());
                        setSelectionMode(true);
                      }
                    }}
                  >
                    <CheckSquare size={16} className="ms-1" />
                    {selectionMode ? "انصراف" : "انتخاب"}
                  </Button>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handleFileChange}
                  aria-label="انتخاب فایل برای آپلود"
                />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="text-sm text-stone-500 dark:text-stone-400">
                {formatNumber(total)} فایل
              </p>
              <p className="hidden sm:block text-xs text-stone-500 dark:text-stone-400">
                تصاویر این کتابخانه با «انتخاب از گالری» در فرم‌های منو، دسته،
                آیتم و لوگوی کسب‌وکار قابل استفاده است.
              </p>
            </div>
          </div>

          {storageBlocked && (
            <PlanUpgradePrompt
              title={
                storage === "not-in-plan"
                  ? "فضای ذخیره‌سازی در پلن فعلی شما فعال نیست"
                  : "فضای ذخیره‌سازی شما پر شده است"
              }
              description={
                storage === "not-in-plan"
                  ? "برای آپلود فایل، پلن اشتراک خود را ارتقا دهید."
                  : "برای آپلود فایل جدید، فایل‌های بلااستفاده را حذف کنید یا پلن اشتراک خود را ارتقا دهید."
              }
            />
          )}

          {pageState === "error" ? (
            <div className="text-center py-10 space-y-3">
              <p className="text-sm text-red-600 dark:text-red-400">
                {error
                  ? getApiMessage(error, "دریافت رسانه‌ها انجام نشد")
                  : "دریافت رسانه‌ها انجام نشد"}
              </p>
              <Button type="button" size="sm" onClick={load}>
                تلاش مجدد
              </Button>
            </div>
          ) : items.length === 0 ? (
            <p className="text-center py-6 text-stone-500 dark:text-stone-400">
              {pageState === "loading"
                ? "در حال دریافت..."
                : search.trim()
                  ? "فایلی با این مشخصات پیدا نشد"
                  : "فایلی در کتابخانه رسانه وجود ندارد"}
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
              {items.map((item) => (
                <MediaCard
                  key={item.id}
                  item={item}
                  selectionMode={selectionMode}
                  selected={selectedIds.has(item.id)}
                  onToggle={() => toggleSelected(item.id)}
                  onPreview={() => setPreview(item)}
                  onDelete={() => setDeleteId(item.id)}
                />
              ))}
            </div>
          )}

          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={handlePageChange}
          />
        </Card>

        {/* Selection strip — sticky on phones, in flow from md up */}
        {selectionMode && (
          <div className="sticky bottom-[calc(3.5rem_+_env(safe-area-inset-bottom))] md:static md:bottom-auto z-20 rounded-2xl bg-cream-50 dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-3 flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-stone-900 dark:text-stone-100">
              {formatNumber(selectedIds.size)} فایل انتخاب شد
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={toggleSelectAll}
            >
              {allSelected ? "لغو انتخاب همه" : "انتخاب همه صفحه"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={exitSelection}
            >
              انصراف
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              className="w-full sm:w-auto sm:ms-auto"
              disabled={selectedIds.size === 0}
              onClick={() => setBulkConfirmOpen(true)}
            >
              <Trash2 size={16} className="ms-1" />
              حذف انتخاب‌شده‌ها
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
