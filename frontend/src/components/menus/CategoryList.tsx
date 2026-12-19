"use client";

import { Plus, ArrowLeft, ArrowRight, Eye } from "lucide-react";
import { useAppSelector } from "@/store/hooks";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { formatNumber } from "@/libs/price";
import CategoryItem from "./CategoryItem";
import AddEditCategoryModal from "./AddEditCategoryModal";
import {
  draftCategoryToRow,
  loadedCategoryToRow,
} from "@/features/menu/editor-draft";
import type {
  CategoryRow,
  DraftCategory,
  DraftController,
} from "@/features/menu/editor-draft";

interface CategoryListProps {
  nextStep: () => void;
  prevStep: () => void;
  continueLabel?: string;
  hideContinue?: boolean;
  /**
   * When set, the «مشاهده منوها» exit goes through the caller instead of
   * `router.push` directly, so the wizard can confirm before leaving
   * (issue #104). The edit page omits it and keeps the plain push.
   */
  onExit?: (href: string) => void;
  /**
   * Present only on `/dashboard/menus/[id]`: the draft controller plus the
   * rows it currently holds. With it nothing here sends anything — the page's
   * one save button writes the whole menu. Without it — the creation wizard —
   * every button saves or deletes its own row, exactly as it always has.
   */
  draft?: DraftController;
  draftCategories?: DraftCategory[];
}

const CategoryList: React.FC<CategoryListProps> = ({
  nextStep,
  prevStep,
  continueLabel = "ادامه",
  hideContinue = false,
  onExit,
  draft,
  draftCategories,
}) => {
  const menu = useAppSelector((state) => state.menu.menu);
  const pending = useAppSelector((state) => state.menu.pending);
  const router = useRouter();

  const [addCategoryModalOpen, setAddCategoryModalOpen] = useState(false);

  const categories: CategoryRow[] = useMemo(
    () =>
      draft
        ? (draftCategories ?? [])
            .filter((category) => !category.removed)
            .map(draftCategoryToRow)
        : (menu?.categories ?? []).map(loadedCategoryToRow),
    [draft, draftCategories, menu]
  );

  return (
    <>
      <AddEditCategoryModal
        isOpen={addCategoryModalOpen}
        onClose={() => {
          setAddCategoryModalOpen(false);
        }}
        menuId={menu?.id || ""}
        onSave={
          draft ? (values) => draft.categories.add(values) : undefined
        }
      />
      <div className="space-y-4">
        <div>
          <h2 className="text-xl md:text-2xl font-bold text-stone-900 dark:text-stone-100">
            مدیریت دسته‌بندی‌ها
          </h2>
          <p className="text-stone-500 dark:text-stone-400 mt-1 text-sm">
            {menu
              ? `دسته‌های منوی «${menu.name}» را اضافه کنید و داخل هر دسته، آیتم و رسپی‌اش را بسازید.`
              : "ابتدا منو را بسازید."}
          </p>
        </div>

        <Card className="p-4">
          <div className="flex justify-between items-center mb-3 gap-2 flex-wrap">
            <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
              دسته‌بندی‌ها
              <span className="text-xs font-normal text-stone-500 dark:text-stone-400 ms-2">
                ({formatNumber(categories.length)})
              </span>
            </h2>
            <Button
              type="button"
              size="sm"
              onClick={() => setAddCategoryModalOpen(true)}
              disabled={draft ? !menu?.id : !menu?.id || pending}
              className="motion-reduce:transition-none w-full sm:w-auto min-h-11"
            >
              <Plus size={16} /> افزودن دسته
            </Button>
          </div>

          {!menu?.id ? (
            <p className="text-sm text-stone-500 dark:text-stone-400 text-center py-6">
              ابتدا در مرحله قبل منو را بسازید تا بتوانید دسته اضافه کنید.
            </p>
          ) : categories.length === 0 ? (
            <div className="text-center py-8 space-y-3">
              <p className="text-sm text-stone-500 dark:text-stone-400">
                هنوز دسته‌ای اضافه نشده است. با اولین دسته شروع کنید — مثلاً
                «پیش‌غذا»، «نوشیدنی» یا «دسر».
              </p>
              <Button
                type="button"
                size="sm"
                onClick={() => setAddCategoryModalOpen(true)}
                className="motion-reduce:transition-none w-full sm:w-auto min-h-11"
              >
                <Plus size={16} /> افزودن اولین دسته
              </Button>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {categories.map((cat) => (
                <CategoryItem key={cat.key ?? cat.id} category={cat} draft={draft} />
              ))}
            </div>
          )}
        </Card>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-between sm:items-center gap-2">
          <div className="flex gap-2 flex-col sm:flex-row">
            {!hideContinue && (
              <Button
                type="button"
                onClick={nextStep}
                disabled={!menu?.id || categories.length === 0}
                className="motion-reduce:transition-none w-full sm:w-auto min-h-11"
              >
                {continueLabel}
                <ArrowLeft size={16} />
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (!menu?.id) return;
                if (onExit) onExit("/dashboard/menus");
                else router.push("/dashboard/menus");
              }}
              className="motion-reduce:transition-none w-full sm:w-auto min-h-11"
            >
              <Eye size={16} /> مشاهده منوها
            </Button>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => prevStep()}
            className="motion-reduce:transition-none w-full sm:w-auto min-h-11"
          >
            بازگشت
            <ArrowRight size={16} />
          </Button>
        </div>
      </div>
    </>
  );
};

export default CategoryList;
