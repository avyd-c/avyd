"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { FileImage, Search } from "lucide-react";
import Modal from "@/components/Modal";
import Pagination from "@/components/dashboard/Pagination";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getMediaList } from "@/store/media/action";
import type { MediaView } from "@/store/media/mediaSlice";
import { getUploadUrl } from "@/libs/menu-image";
import { filterMediaItems } from "@/features/media/library";
import { cn } from "@/libs/utils";

const PAGE_SIZE = 24;

interface GalleryPickerDialogProps {
  isOpen: boolean;
  onClose: () => void;
  /**
   * The chosen asset's stored path (a repo-relative `./uploads/...` string),
   * ready to become the form field's value — no upload involved (#118). The
   * backend stores the string as-is and the reference-counted delete (#115)
   * keeps sharing it safe.
   */
  onSelect: (path: string) => void;
}

/**
 * Gallery pick for upload fields: pages the owner's media library
 * (`GET /media/`, same thunk and slice as the library page) and hands the
 * chosen asset's path back, so an item reuses a photo instead of
 * re-uploading it.
 */
export function GalleryPickerDialog({
  isOpen,
  onClose,
  onSelect,
}: GalleryPickerDialogProps) {
  const dispatch = useAppDispatch();
  const { items, total, pending } = useAppSelector((state) => state.media);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<MediaView | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    // A new selection per open; the page persists, so reopening resumes
    // where the owner left off.
    setSelected(null);
    dispatch(getMediaList({ page, limit: PAGE_SIZE }));
  }, [dispatch, isOpen, page]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filtered = filterMediaItems(items, query);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="انتخاب از گالری"
      maxWidth="max-w-lg"
    >
      <div className="p-4 space-y-4">
        <div className="relative">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="جست‌وجو در نام یا نوع فایل..."
            aria-label="جست‌وجو در گالری"
            className="w-full pl-4 pr-10 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-900 dark:text-stone-100 placeholder:text-stone-500 dark:placeholder:text-stone-400"
          />
          <Search
            size={18}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
          />
        </div>
        {pending && items.length === 0 ? (
          <p className="text-center py-6 text-sm text-stone-500 dark:text-stone-400">
            در حال دریافت...
          </p>
        ) : items.length === 0 ? (
          <p className="text-center py-6 text-sm text-stone-500 dark:text-stone-400">
            فایلی در کتابخانه رسانه وجود ندارد
          </p>
        ) : filtered.length === 0 ? (
          <p className="text-center py-6 text-sm text-stone-500 dark:text-stone-400">
            فایلی با این مشخصات پیدا نشد
          </p>
        ) : (
          <div
            className="grid grid-cols-3 sm:grid-cols-4 gap-2"
            role="listbox"
            aria-label="تصاویر گالری"
          >
            {filtered.map((item) => {
              const isImage = item.mimetype.startsWith("image/");
              const active = selected?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  aria-label={item.filename}
                  onClick={() => setSelected(item)}
                  className={cn(
                    "relative aspect-square rounded-lg overflow-hidden border-2 transition cursor-pointer",
                    "focus:outline-none focus:ring-2 focus:ring-ember-500",
                    active
                      ? "border-ember-500"
                      : "border-stone-200 dark:border-white/10 hover:border-ember-500"
                  )}
                >
                  {isImage && item.path ? (
                    <Image
                      src={getUploadUrl(item.path)}
                      alt={item.filename}
                      fill
                      sizes="120px"
                      // Backend bytes: unoptimized so the browser fetches
                      // /api/uploads/* straight from Nginx (the Next optimizer
                      // cannot resolve relative backend srcs internally).
                      unoptimized
                      className="object-cover"
                    />
                  ) : (
                    <span className="w-full h-full grid place-items-center bg-stone-100 dark:bg-white/5 text-stone-400 dark:text-stone-500">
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

        <div className="flex justify-end gap-2 flex-wrap">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm rounded-xl bg-stone-100 dark:bg-white/5 text-stone-700 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-white/10 cursor-pointer transition"
          >
            لغو
          </button>
          <button
            type="button"
            disabled={!selected}
            onClick={() => {
              if (selected) onSelect(selected.path);
            }}
            className="px-4 py-2 text-sm rounded-xl bg-ember-500 text-white hover:bg-ember-600 cursor-pointer transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            انتخاب
          </button>
        </div>
      </div>
    </Modal>
  );
}
