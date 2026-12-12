"use client";

import { ChefHat, Pencil, Trash } from "lucide-react";
import React, { useState } from "react";
import ConfirmDialog from "../ConfirmDialog";
import Modal from "../Modal";
import { deleteItem } from "@/store/menu/action";
import { notifySuccess, notifyError } from "@/libs/toast";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { formatPrice } from "@/libs/price";
import { isFeatureAllowed } from "@/store/subscription/format";
import { RecipeForm } from "@/features/inventory/forms/RecipeForm";
import AddEditItemModal from "./AddEditItemModal";
import type { DraftController, ItemRow } from "@/features/menu/editor-draft";

interface ItemProps {
  item: ItemRow;
  /**
   * Present only on `/dashboard/menus/[id]`. With it the row writes into the
   * page's draft and sends nothing; without it — the creation wizard — the row
   * saves and deletes itself exactly as it always has.
   */
  draft?: DraftController;
  /** The draft key of the category this row sits in. */
  categoryKey?: string;
}

const Item: React.FC<ItemProps> = ({ item, draft, categoryKey }) => {
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);
  const [isEditItemModalOpen, setIsEditItemModalOpen] =
    useState<boolean>(false);
  const [isRecipeModalOpen, setIsRecipeModalOpen] = useState<boolean>(false);
  const dispatch = useAppDispatch();
  const currentPlan = useAppSelector((state) => state.subscription.current);
  const recipeEnabled =
    currentPlan === null ||
    isFeatureAllowed(currentPlan.plan.limits, "inventory");
  // One shared `pending` for the whole slice: the row's buttons stay disabled
  // while any write is in flight, so a second delete cannot be queued behind
  // the first. A draft row sends nothing, so nothing ever sets it.
  const pending = useAppSelector((state) => state.menu.pending);

  const itemKey = item.key ?? item.id ?? "";
  const disabled = draft ? false : pending;

  const confirmDeleteItem = () => {
    if (draft) {
      if (categoryKey) draft.items.remove(categoryKey, itemKey);
      setConfirmDelete(false);
      return;
    }
    if (!item.id) return;
    dispatch(deleteItem(item.id))
      .unwrap()
      .then((res) => {
        notifySuccess(res.message, "آیتم حذف شد");
      })
      .catch((err) => {
        notifyError(err);
      })
      .finally(() => {
        setConfirmDelete(false);
      });
  };

  return (
    <div
      className="p-2 rounded-lg bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 flex justify-between items-center gap-2 flex-wrap"
    >
      <ConfirmDialog
        isOpen={confirmDelete}
        title="حذف آیتم"
        description="آیا مطمئن هستید که می‌خواهید این آیتم را حذف کنید؟ این کار قابل بازگشت نیست."
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={disabled}
        onConfirm={confirmDeleteItem}
        onCancel={() => setConfirmDelete(false)}
      />
      <AddEditItemModal
        isOpen={isEditItemModalOpen}
        onClose={() => setIsEditItemModalOpen(false)}
        defaultValue={item}
        onSubmit={
          draft && categoryKey
            ? (values) => draft.items.update(categoryKey, itemKey, values)
            : undefined
        }
      />
      {item.id && recipeEnabled && (
        <Modal
          isOpen={isRecipeModalOpen}
          onClose={() => setIsRecipeModalOpen(false)}
          title={`رسپی «${item.name}»`}
          maxWidth="max-w-lg"
          mobileSheet
        >
          <RecipeForm
            menuItemId={item.id}
            onSaved={() => setIsRecipeModalOpen(false)}
          />
        </Modal>
      )}
      <div className="min-w-0 flex-1">
        <p className="font-medium text-sm text-stone-900 dark:text-stone-100 truncate">
          {item.name}
          {!item.available && (
            <span className="text-xs text-red-500 mr-1">(ناموجود)</span>
          )}
        </p>
        <p className="text-xs text-stone-500 dark:text-stone-400">
          {formatPrice(item.price)}
        </p>
      </div>
      <div className="flex gap-1 shrink-0">
        {item.id && recipeEnabled && (
          <button
            type="button"
            onClick={() => {
              setIsRecipeModalOpen(true);
            }}
            disabled={disabled}
            aria-label="رسپی آیتم"
            title="رسپی آیتم"
            className="w-9 h-9 grid place-items-center rounded-lg hover:bg-ember-500/10 text-ember-600 dark:text-ember-200 transition-colors motion-reduce:transition-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
          >
            <ChefHat size={15} />
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setIsEditItemModalOpen(true);
          }}
          disabled={disabled}
          aria-label="ویرایش آیتم"
          title="ویرایش آیتم"
          className="w-9 h-9 grid place-items-center rounded-lg hover:bg-ember-500/10 text-ember-600 dark:text-ember-200 transition-colors motion-reduce:transition-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
        >
          <Pencil size={15} />
        </button>
        <button
          type="button"
          onClick={() => {
            setConfirmDelete(true);
          }}
          disabled={disabled}
          aria-label="حذف آیتم"
          title="حذف آیتم"
          className="w-9 h-9 grid place-items-center rounded-lg hover:bg-red-500/10 text-red-500 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
        >
          <Trash size={15} />
        </button>
      </div>
    </div>
  );
};

export default Item;
