"use client";

import { useEffect, useState } from "react";
import { FileImage, Search } from "lucide-react";
import Modal from "@/components/Modal";
import Pagination from "@/components/dashboard/Pagination";
import { UploadedImage } from "@/components/media/UploadedImage";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getMediaList } from "@/store/media/action";
import { filterMediaItems } from "@/features/media/library";
import { cn } from "@/libs/utils";

const PAGE_SIZE = 12;

interface ReceiptPickerProps {
  /** The chosen media id (`""` = no receipt) — what the expense DTO takes. */
  value: string;
  onChange: (mediaId: string) => void;
}

/**
 * Optional receipt for an expense: pick an asset from the owner's media
 * library (`GET /media/`) and keep its id, not its path — the expense wire
 * stores `receiptMediaId`.
 *
 * The library page is shared with every other media surface (`getMediaList` /
 * `state.media`), exactly like `GalleryPickerDialog`; a picked id that is not
 * on the loaded page still renders as a chip instead of disappearing, because
 * the id is the value and the thumbnail is only a preview.
 */
export function ReceiptPicker({ value, onChange }: ReceiptPickerProps) {
  const dispatch = useAppDispatch();
  const { items, total, pending, error } = useAppSelector(
    (state) => state.media
  );
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) return;
    dispatch(getMediaList({ page, limit: PAGE_SIZE }));
  }, [dispatch, open, page]);

  const selected = items.find((item) => item.id === value) ?? null;
  const filtered = filterMediaItems(items, query);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const isImage = selected?.mimetype.startsWith("image/") ?? false;

  return (
    <div className="flex flex-col space-y-1">
      <span className="text-sm font-medium text-stone-700 dark:text-stone-300">
        رسید{" "}
        <span className="text-xs font-normal text-stone-500 dark:text-stone-400">
          (اختیاری)
        </span>
      </span>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-stone-300 p-2 dark:border-white/10 bg-white dark:bg-night-800">
        {value ? (
          <span className="flex min-w-0 flex-1 items-center gap-2">
            {selected && isImage ? (
              <UploadedImage
                path={selected.path}
                alt={selected.filename}
                width={40}
                height={40}
                className="h-10 w-10 shrink-0 rounded-lg object-cover"
              />
            ) : (
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-stone-100 text-stone-400 dark:bg-white/5 dark:text-stone-500">
                <FileImage size={18} />
              </span>
            )}
            <span
              dir="ltr"
              className="min-w-0 truncate text-left text-xs text-stone-700 dark:text-stone-300"
            >
              {selected?.filename ?? "رسید انتخاب‌شده"}
            </span>
          </span>
        ) : (
          <span className="flex-1 text-sm text-stone-500 dark:text-stone-400">
            رسیدی انتخاب نشده است
          </span>
        )}

        <button
          type="button"
          onClick={() => setOpen(true)}
          className="shrink-0 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs text-stone-700 transition hover:border-ember-500 motion-reduce:transition-none dark:border-white/10 dark:text-stone-300 cursor-pointer"
        >
          انتخاب از گالری
        </button>
        {value && (
          <button
            type="button"
            onClick={() => onChange("")}
            className="shrink-0 rounded-lg px-2.5 py-1.5 text-xs text-red-600 transition hover:bg-red-500/10 motion-reduce:transition-none dark:text-red-400 cursor-pointer"
          >
            حذف
          </button>
        )}
      </div>

      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title="انتخاب رسید از کتابخانه رسانه"
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <div className="relative">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="جست‌وجو در نام یا نوع فایل..."
              aria-label="جست‌وجو در کتابخانه رسانه"
              className="w-full rounded-xl border border-stone-200 py-2 pl-4 pr-10 text-sm text-stone-900 placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-ember-500 dark:border-white/10 dark:bg-night-800 dark:text-stone-100 dark:placeholder:text-stone-400"
            />
            <Search
              size={18}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
            />
          </div>

          {error && items.length === 0 ? (
            <p className="py-6 text-center text-sm text-red-600 dark:text-red-400">
              دریافت کتابخانه رسانه انجام نشد.
            </p>
          ) : pending && items.length === 0 ? (
            <p className="py-6 text-center text-sm text-stone-500 dark:text-stone-400">
              در حال دریافت...
            </p>
          ) : items.length === 0 ? (
            <p className="py-6 text-center text-sm text-stone-500 dark:text-stone-400">
              فایلی در کتابخانه رسانه وجود ندارد
            </p>
          ) : filtered.length === 0 ? (
            <p className="py-6 text-center text-sm text-stone-500 dark:text-stone-400">
              فایلی با این مشخصات پیدا نشد
            </p>
          ) : (
            <div
              className="grid grid-cols-3 gap-2 sm:grid-cols-4"
              role="listbox"
              aria-label="فایل‌های کتابخانه رسانه"
            >
              {filtered.map((item) => {
                const image = item.mimetype.startsWith("image/");
                const active = item.id === value;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    aria-label={item.filename}
                    onClick={() => {
                      onChange(item.id);
                      setOpen(false);
                    }}
                    className={cn(
                      "relative aspect-square overflow-hidden rounded-lg border-2 transition motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-ember-500 cursor-pointer",
                      active
                        ? "border-ember-500"
                        : "border-stone-200 hover:border-ember-500 dark:border-white/10"
                    )}
                  >
                    {image && item.path ? (
                      <UploadedImage
                        path={item.path}
                        variant="thumb"
                        alt={item.filename}
                        fill
                        sizes="120px"
                        className="object-cover"
                      />
                    ) : (
                      <span className="grid h-full w-full place-items-center bg-stone-100 text-stone-400 dark:bg-white/5 dark:text-stone-500">
                        <FileImage size={20} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <Pagination
            currentPage={page}
            totalPages={totalPages}
            onPageChange={setPage}
          />
        </div>
      </Modal>
    </div>
  );
}
