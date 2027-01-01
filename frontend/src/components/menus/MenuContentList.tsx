"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
  ChefHat,
  ChevronDown,
  ImagePlus,
  MoreVertical,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import useImagePreview from "@/components/menus/draft/useImagePreview";
import { filterMenuContent } from "@/features/menu/editor-sections";
import type { CategoryRow, ItemRow } from "@/features/menu/editor-draft";
import { formatNumber, formatPrice } from "@/libs/price";
import { cn } from "@/libs/utils";

interface MenuContentListProps {
  categories: CategoryRow[];
  recipeEnabled: boolean;
  search: string;
  onSearchChange: (value: string) => void;
  onAddCategory: () => void;
  onEditCategory: (category: CategoryRow) => void;
  onAddItem: (category: CategoryRow) => void;
  onEditItem: (category: CategoryRow, item: ItemRow) => void;
  onOpenRecipe: (item: ItemRow) => void;
  onRequestDeleteItem: (category: CategoryRow, item: ItemRow) => void;
  onRequestDeleteCategory: (category: CategoryRow) => void;
  /** A just-created item id to scroll to, open up and focus. */
  revealItemId?: string | null;
  onRevealed?: () => void;
}

const categoryKeyOf = (category: CategoryRow, index: number): string =>
  category.id ?? category.key ?? `category-${index}`;

const itemKeyOf = (item: ItemRow, index: number): string =>
  item.id ?? item.key ?? `item-${index}`;

/** 40px category thumbnail (stored path or object URL), square placeholder otherwise. */
function CategoryThumb({ category }: { category: CategoryRow }) {
  const preview = useImagePreview(category.image);
  if (preview) {
    return (
      <Image
        src={preview}
        alt={category.name}
        width={40}
        height={40}
        // Stored paths are backend bytes: always unoptimized so the browser
        // fetches /api/uploads/* straight from Nginx (CategoryItem pattern).
        unoptimized
        className="h-10 w-10 shrink-0 rounded-lg border border-stone-200 object-cover dark:border-white/10"
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-stone-200 bg-stone-50 text-stone-400 dark:border-white/10 dark:bg-white/5 dark:text-stone-500"
    >
      <ImagePlus size={16} />
    </span>
  );
}

const opsButtonClass =
  "grid min-h-11 min-w-11 shrink-0 cursor-pointer place-items-center rounded-lg text-stone-500 transition hover:bg-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 motion-reduce:transition-none dark:text-stone-300 dark:hover:bg-white/10";

const opsMenuClass =
  "absolute end-0 top-full z-20 mt-1 flex min-w-44 flex-col rounded-xl border border-stone-200 bg-white p-1 shadow-lg dark:border-white/10 dark:bg-night-800";

const opsItemClass =
  "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 text-start text-sm transition hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 motion-reduce:transition-none dark:hover:bg-white/5";

export function MenuContentList({
  categories,
  recipeEnabled,
  search,
  onSearchChange,
  onAddCategory,
  onEditCategory,
  onAddItem,
  onEditItem,
  onOpenRecipe,
  onRequestDeleteItem,
  onRequestDeleteCategory,
  revealItemId,
  onRevealed,
}: MenuContentListProps) {
  // Collapsed by default: a long menu opens as a scan-able index, and only
  // the category the owner taps (or a reveal) unfolds.
  const [openKeys, setOpenKeys] = useState<string[]>([]);
  // One ops menu at a time, keyed by its row (`owning category` / item id).
  const [opsMenu, setOpsMenu] = useState<string | null>(null);

  const filtered = useMemo(
    () => filterMenuContent(categories, search),
    [categories, search]
  );

  const toggleCategory = (key: string) =>
    setOpenKeys((current) =>
      current.includes(key)
        ? current.filter((open) => open !== key)
        : [...current, key]
    );

  const toggleMenu = (key: string) =>
    setOpsMenu((current) => (current === key ? null : key));

  useEffect(() => {
    if (!opsMenu) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpsMenu(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [opsMenu]);

  // A just-created item lives somewhere in the full (unfiltered) tree: clear
  // any search hiding it, unfold its category, then scroll + focus its row.
  useEffect(() => {
    if (!revealItemId) return;
    const ownerIndex = categories.findIndex((category) =>
      category.items.some((item) => item.id === revealItemId)
    );
    // Not in the loaded tree yet (the create answer is still landing):
    // keep the id and let the next `categories` pass retry, instead of
    // clearing it before the row could ever be found.
    if (ownerIndex < 0) return;
    const ownerKey = categoryKeyOf(categories[ownerIndex], ownerIndex);
    setOpenKeys((current) =>
      current.includes(ownerKey) ? current : [...current, ownerKey]
    );
    setOpsMenu(null);
    if (search) onSearchChange("");
    const frame = requestAnimationFrame(() => {
      const row = document.getElementById(`menu-item-${revealItemId}`);
      if (!row) return;
      row.scrollIntoView({ block: "nearest" });
      row.focus({ preventScroll: true });
      // Cleared only once the row was actually revealed; a miss keeps the
      // id alive for the next effect pass (search clearing re-renders).
      onRevealed?.();
    });
    return () => cancelAnimationFrame(frame);
    // `search` is listed so clearing it re-runs the reveal once the row is
    // actually in the DOM; `onRevealed` clears the id, ending the cycle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealItemId, categories, search]);

  const query = search.trim();
  const noResults = query !== "" && filtered.length === 0;

  return (
    <div className="space-y-4">
      {opsMenu && (
        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          onClick={() => setOpsMenu(null)}
          className="fixed inset-0 z-10 cursor-default"
        />
      )}

      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
          دسته‌بندی‌ها
        </h2>
        <Badge tone="neutral">{formatNumber(categories.length)}</Badge>
        <Button
          type="button"
          onClick={onAddCategory}
          className="ms-auto min-h-11 w-full gap-2 sm:w-auto"
        >
          <Plus size={16} aria-hidden="true" />
          افزودن دسته
        </Button>
      </div>

      <div className="space-y-2">
        <div className="relative">
          <Search
            size={16}
            aria-hidden="true"
            className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
          />
          <input
            type="text"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            aria-label="جست‌وجوی آیتم یا دسته"
            placeholder="جست‌وجوی آیتم یا دسته"
            className="min-h-11 w-full rounded-xl border border-stone-200 bg-white py-2 pl-4 pr-10 text-sm text-stone-900 transition focus:outline-none focus:ring-2 focus:ring-ember-500 motion-reduce:transition-none dark:border-white/10 dark:bg-night-800 dark:text-stone-100"
          />
        </div>
        {query !== "" && (
          <button
            type="button"
            onClick={() => onSearchChange("")}
            className="inline-flex min-h-11 cursor-pointer items-center rounded-lg px-2 text-sm font-medium text-ember-700 transition hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 motion-reduce:transition-none dark:text-ember-200"
          >
            پاک‌کردن جست‌وجو
          </button>
        )}
      </div>

      {noResults ? (
        <div className="space-y-2 rounded-2xl border border-dashed border-stone-300 bg-white p-4 text-center dark:border-white/15 dark:bg-night-800">
          <p className="text-sm text-stone-500 dark:text-stone-400">
            برای «{query}» آیتم یا دسته‌ای پیدا نشد
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => onSearchChange("")}
            className="min-h-11"
          >
            پاک‌کردن جست‌وجو
          </Button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="space-y-2 rounded-2xl border border-dashed border-stone-300 bg-white p-4 text-center dark:border-white/15 dark:bg-night-800">
          <p className="text-sm text-stone-500 dark:text-stone-400">
            هنوز دسته‌بندی‌ای در این منو نیست
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={onAddCategory}
            className="min-h-11 gap-2"
          >
            <Plus size={16} aria-hidden="true" />
            افزودن دسته
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((category, categoryIndex) => {
            const key = categoryKeyOf(category, categoryIndex);
            // While searching, every surviving category is unfolded: a
            // match the owner cannot see would read as "not found".
            const open = openKeys.includes(key) || query !== "";
            const catMenuKey = `category:${key}`;
            const catMenuOpen = opsMenu === catMenuKey;
            return (
              <section
                key={key}
                className="rounded-2xl border border-stone-200 bg-white p-3 shadow-sm dark:border-white/10 dark:bg-night-800"
              >
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => toggleCategory(key)}
                    aria-expanded={open}
                    className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-xl px-1 text-start transition hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 motion-reduce:transition-none dark:hover:bg-white/5"
                  >
                    <CategoryThumb category={category} />
                    <span className="min-w-0 flex-1">
                      <span className="block line-clamp-2 text-sm font-semibold text-stone-900 dark:text-stone-100">
                        {category.name}
                      </span>
                      <span className="block text-xs text-stone-500 dark:text-stone-400">
                        {formatNumber(category.items.length)} آیتم
                      </span>
                    </span>
                    <ChevronDown
                      size={18}
                      aria-hidden="true"
                      className={cn(
                        "shrink-0 text-stone-400 transition-transform motion-reduce:transform-none motion-reduce:transition-none dark:text-stone-500",
                        open && "rotate-180"
                      )}
                    />
                  </button>

                  <div className={cn("relative shrink-0", catMenuOpen && "z-20")}>
                    <button
                      type="button"
                      onClick={() => toggleMenu(catMenuKey)}
                      aria-label={`عملیات دستهٔ ${category.name}`}
                      aria-expanded={catMenuOpen}
                      className={opsButtonClass}
                    >
                      <MoreVertical size={18} aria-hidden="true" />
                    </button>
                    {catMenuOpen && (
                      <div className={opsMenuClass}>
                        <button
                          type="button"
                          onClick={() => {
                            setOpsMenu(null);
                            onEditCategory(category);
                          }}
                          className={opsItemClass}
                        >
                          <Pencil size={16} aria-hidden="true" />
                          ویرایش دسته
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOpsMenu(null);
                            onRequestDeleteCategory(category);
                          }}
                          className={cn(
                            opsItemClass,
                            "text-red-600 hover:bg-red-500/10 dark:text-red-400 dark:hover:bg-red-500/10"
                          )}
                        >
                          <Trash2 size={16} aria-hidden="true" />
                          حذف دسته
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {open && (
                  <div className="mt-2 space-y-2">
                    {category.items.length > 0 ? (
                      category.items.map((item, itemIndex) => {
                        const menuKey = `item:${itemKeyOf(item, itemIndex)}`;
                        const menuOpen = opsMenu === menuKey;
                        return (
                          <div
                            key={itemKeyOf(item, itemIndex)}
                            className="flex items-center gap-1 rounded-xl border border-stone-200 bg-stone-50 p-1 dark:border-white/10 dark:bg-white/5"
                          >
                            <button
                              type="button"
                              id={`menu-item-${item.id ?? item.key ?? itemKeyOf(item, itemIndex)}`}
                              onClick={() => onEditItem(category, item)}
                              className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg px-2 text-start transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 motion-reduce:transition-none dark:hover:bg-white/10"
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block line-clamp-2 text-sm font-medium text-stone-900 dark:text-stone-100">
                                  {item.name}
                                </span>
                                {!item.available && (
                                  <Badge tone="danger" className="mt-1">
                                    ناموجود
                                  </Badge>
                                )}
                              </span>
                              <span className="shrink-0 whitespace-nowrap text-sm text-stone-600 dark:text-stone-300">
                                {formatPrice(item.price)}
                              </span>
                            </button>

                            {item.id && recipeEnabled && (
                              <button
                                type="button"
                                onClick={() => onOpenRecipe(item)}
                                aria-label={`رسپی ${item.name}`}
                                className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-ember-700 transition hover:bg-ember-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ember-500 motion-reduce:transition-none dark:text-ember-200 dark:hover:bg-ember-500/15"
                              >
                                <ChefHat size={16} aria-hidden="true" />
                                رسپی
                              </button>
                            )}

                            <div
                              className={cn(
                                "relative shrink-0",
                                menuOpen && "z-20"
                              )}
                            >
                              <button
                                type="button"
                                onClick={() => toggleMenu(menuKey)}
                                aria-label={`عملیات آیتمٔ ${item.name}`}
                                aria-expanded={menuOpen}
                                className={opsButtonClass}
                              >
                                <MoreVertical size={18} aria-hidden="true" />
                              </button>
                              {menuOpen && (
                                <div className={opsMenuClass}>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpsMenu(null);
                                      onEditItem(category, item);
                                    }}
                                    className={opsItemClass}
                                  >
                                    <Pencil size={16} aria-hidden="true" />
                                    ویرایش آیتم
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpsMenu(null);
                                      onRequestDeleteItem(category, item);
                                    }}
                                    className={cn(
                                      opsItemClass,
                                      "text-red-600 hover:bg-red-500/10 dark:text-red-400 dark:hover:bg-red-500/10"
                                    )}
                                  >
                                    <Trash2 size={16} aria-hidden="true" />
                                    حذف آیتم
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      <div className="space-y-2 py-2 text-center">
                        <p className="text-sm text-stone-500 dark:text-stone-400">
                          هنوز آیتمی در این دسته نیست
                        </p>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => onAddItem(category)}
                          className="min-h-11 gap-2"
                        >
                          <Plus size={16} aria-hidden="true" />
                          افزودن اولین آیتم
                        </Button>
                      </div>
                    )}

                    {category.items.length > 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => onAddItem(category)}
                        className="mt-2 min-h-11 w-full gap-2 border-dashed"
                      >
                        <Plus size={16} aria-hidden="true" />
                        افزودن آیتم به {category.name}
                      </Button>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
