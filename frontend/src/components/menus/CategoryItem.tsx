"use client";

import React, { useState } from "react";
import { Pencil, Plus, Trash } from "lucide-react";
import Image from "next/image";
import Item from "./Item";
import ConfirmDialog from "../ConfirmDialog";
import { deleteCategory } from "@/store/menu/action";
import { notifySuccess, notifyError } from "@/libs/toast";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { Button } from "@/components/Button";
import AddEditCategoryModal from "./AddEditCategoryModal";
import AddEditItemModal from "./AddEditItemModal";
import useImagePreview from "./draft/useImagePreview";
import { formatNumber } from "@/libs/price";
import type { CategoryRow, DraftController } from "@/features/menu/editor-draft";

interface CategoryItemProps {
  category: CategoryRow;
  /**
   * Present only on `/dashboard/menus/[id]`. With it this row and the items
   * inside it write into the page's draft and send nothing; without it — the
   * creation wizard — every button saves or deletes itself exactly as it
   * always has.
   */
  draft?: DraftController;
}

const CategoryItem: React.FC<CategoryItemProps> = ({ category, draft }) => {
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState<boolean>(false);
  const [isAddItemModalOpen, setIsAddItemModalOpen] = useState<boolean>(false);

  const dispatch = useAppDispatch();
  // One shared `pending` for the whole slice: while a write is in flight the
  // row's own buttons stay out of reach, so a second delete cannot be queued
  // behind the first. A draft row sends nothing, so nothing ever sets it.
  const pending = useAppSelector((state) => state.menu.pending);

  const categoryKey = category.key ?? category.id ?? "";
  const categoryId = category.id ?? "";
  const disabled = draft ? false : pending;
  const preview = useImagePreview(category.image);
  // The items that are still in the draft. A row the owner flagged for
  // deletion is out of the editor, not out of the save.
  const items = category.items;

  const confirmDeleteCategory = () => {
    if (draft) {
      draft.categories.remove(categoryKey);
      setConfirmDelete(false);
      return;
    }
    if (!categoryId) return;
    dispatch(deleteCategory(categoryId))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "دسته حذف شد");
      })
      .catch((err) => {
        notifyError(err);
      })
      .finally(() => {
        setConfirmDelete(false);
      });
  };

  return (
    <div className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-3 transition-colors motion-reduce:transition-none hover:bg-stone-50 dark:hover:bg-white/5">
      <ConfirmDialog
        isOpen={confirmDelete}
        title="حذف دسته‌بندی"
        description="با حذف این دسته‌بندی، همه آیتم‌های داخل آن هم حذف می‌شوند. این کار قابل بازگشت نیست."
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={disabled}
        onConfirm={confirmDeleteCategory}
        onCancel={() => setConfirmDelete(false)}
      />
      <AddEditCategoryModal
        isOpen={isEditModalOpen}
        onClose={() => {
          setIsEditModalOpen(false);
        }}
        defaultValue={{
          categoryId,
          name: category.name,
          image: typeof category.image === "string" ? category.image : "",
          translations: category.translations,
        }}
        menuId=""
        onSave={
          draft
            ? (values) => draft.categories.update(categoryKey, values)
            : undefined
        }
      />
      <AddEditItemModal
        isOpen={isAddItemModalOpen}
        onClose={() => setIsAddItemModalOpen(false)}
        categoryId={categoryId}
        onSubmit={
          draft
            ? (values) => draft.items.add(categoryKey, values)
            : undefined
        }
      />
      <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          {preview && (
            <Image
              src={preview}
              alt={category.name}
              width={40}
              height={40}
              // Stored paths are backend bytes: always unoptimized so the
              // browser fetches /api/uploads/* straight from Nginx.
              unoptimized
              className="w-10 h-10 rounded-lg object-cover border border-stone-200 dark:border-white/10"
            />
          )}
          <span className="min-w-0">
            <span className="block font-medium text-stone-900 dark:text-stone-100 truncate">
              {category.name}
            </span>
            <span className="block text-xs text-stone-500 dark:text-stone-400">
              {formatNumber(items.length)} آیتم
            </span>
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setIsEditModalOpen(true);
            }}
            disabled={disabled}
            aria-label="ویرایش دسته‌بندی"
            title="ویرایش دسته‌بندی"
            className="w-9 h-9 grid place-items-center rounded-lg hover:bg-ember-500/10 text-ember-600 dark:text-ember-200 transition-colors motion-reduce:transition-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Pencil size={16} />
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirmDelete(true);
            }}
            disabled={disabled}
            aria-label="حذف دسته‌بندی"
            title="حذف دسته‌بندی"
            className="w-9 h-9 grid place-items-center rounded-lg hover:bg-red-500/10 text-red-600 dark:text-red-400 transition-colors motion-reduce:transition-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Trash size={16} />
          </button>
        </div>
      </div>

      <div className="space-y-2">
        {items.length > 0 ? (
          items.map((item) => (
            <Item
              key={item.key ?? item.id}
              item={item}
              draft={draft}
              categoryKey={categoryKey}
            />
          ))
        ) : (
          <p className="text-sm text-stone-500 dark:text-stone-400 text-center py-2">
            هنوز آیتمی در این دسته نیست. اولین آیتم را با رسپی‌اش بسازید.
          </p>
        )}
      </div>

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setIsAddItemModalOpen(true);
        }}
        disabled={disabled}
        className="mt-3 w-full motion-reduce:transition-none border-dashed"
      >
        <Plus size={14} /> افزودن آیتم
      </Button>
    </div>
  );
};

export default CategoryItem;
