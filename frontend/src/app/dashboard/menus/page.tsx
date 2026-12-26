"use client";

import { useCallback, useState, useEffect } from "react";
import { Edit, Trash2, Search, Plus, Eye, Copy, Check, QrCode } from "lucide-react";
import Link from "next/link";
import ConfirmDialog from "@/components/ConfirmDialog";
import { ErrorState, StaleNotice } from "@/components/ErrorState";
import {
  classifyLoad,
  loadErrorMessage,
} from "@/features/dashboard/load-state";
import Pagination from "@/components/dashboard/Pagination";
import { Badge } from "@/components/Badge";
import { Card } from "@/components/Card";
import { paginate } from "@/features/order/board";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { deleteMenu, getMenus } from "@/store/menu/action";
import { notifySuccess, notifyError } from "@/libs/toast";
import { isLimitReached } from "@/store/subscription/format";
import { formatNumber } from "@/libs/price";
import { getPublicMenuUrl } from "@/libs/menu-image";
import { MENU_THEME_OPTIONS, normalizeMenuTheme } from "@/features/menu/themes";

const PAGE_SIZE = 8;

export default function MenuList() {
  const menus = useAppSelector((state) => state.menu.menus ?? []);
  const menusTotal = useAppSelector((state) => state.menu.menusTotal ?? 0);
  const pending = useAppSelector((state) => state.menu.pending);
  const error = useAppSelector((state) => state.menu.error);
  // The envelope behind `error`: only it carries the 403 status.
  const lastError = useAppSelector((state) => state.menu.lastError);
  const currentPlan = useAppSelector((state) => state.subscription.current);
  const dispatch = useAppDispatch();
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedMenuId, setSelectedMenuId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 400);
    return () => clearTimeout(t);
  }, [searchTerm]);

  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch]);

  const reloadMenus = useCallback(() => {
    dispatch(
      getMenus({
        page: currentPage,
        limit: PAGE_SIZE,
        search: debouncedSearch || undefined,
      })
    );
  }, [dispatch, currentPage, debouncedSearch]);

  useEffect(() => {
    reloadMenus();
  }, [reloadMenus]);

  // One decision for loading / empty / error / stale (#100). A failed fetch
  // must never fall through to "منویی پیدا نشد".
  const loadState = classifyLoad({ pending, error, count: menus.length });

  const themeLabel = (theme: string) =>
    MENU_THEME_OPTIONS.find((t) => t.id === normalizeMenuTheme(theme))
      ?.label ?? "—";

  const copyPublicLink = async (menuId: string, slug: string) => {
    if (!slug) {
      notifyError("این منو هنوز نشانی عمومی ندارد");
      return;
    }
    const href = getPublicMenuUrl(slug);
    const absolute =
      typeof window !== "undefined"
        ? `${window.location.origin}${href}`
        : href;
    try {
      await navigator.clipboard.writeText(absolute);
      setCopiedId(menuId);
      notifySuccess("لینک عمومی منو کپی شد");
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      notifyError("کپی لینک ناموفق بود");
    }
  };

  const { totalPages, safePage } = paginate(
    menusTotal,
    currentPage,
    PAGE_SIZE
  );

  const menuLimit = currentPlan?.plan.limits.menus ?? null;
  const usedMenus = currentPlan?.usage.menus ?? 0;
  const menuLimitReached = isLimitReached(menuLimit, usedMenus);

  useEffect(() => {
    if (safePage !== currentPage) setCurrentPage(safePage);
  }, [safePage, currentPage]);

  const confirmDelete = () => {
    if (selectedMenuId) {
      setDeleting(true);
      dispatch(deleteMenu(selectedMenuId))
        .unwrap()
        .then((res) => {
          notifySuccess(res.message, "منو حذف شد");
          reloadMenus();
        })
        .catch((err) => {
          notifyError(err);
        })
        .finally(() => {
          setDeleting(false);
          setSelectedMenuId(null);
        });
    }
  };

  return (
    <>
      <ConfirmDialog
        isOpen={!!selectedMenuId}
        title="حذف منو"
        description="آیا مطمئن هستید که می‌خواهید این منو را حذف کنید؟"
        confirmText="بله، حذف کن"
        cancelText="لغو"
        pending={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setSelectedMenuId(null)}
      />
      <Card>
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100">
            مدیریت منوها
          </h1>

          {menuLimitReached ? (
            <Link
              href="/dashboard/menu/create"
              title="پلن خود را ارتقا دهید یا پیش‌نویس‌های ناتمام را حذف کنید"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-stone-200 dark:bg-white/10 text-stone-600 dark:text-stone-300 text-sm hover:bg-stone-300 dark:hover:bg-white/15 transition motion-reduce:transition-none cursor-pointer"
            >
              <Plus size={18} />
              ایجاد منوی جدید (سقف پلن)
            </Link>
          ) : (
            <Link
              href="/dashboard/menu/create"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-ember-500 hover:bg-ember-600 text-white text-sm font-medium transition motion-reduce:transition-none cursor-pointer"
            >
              <Plus size={18} />
              ایجاد منوی جدید
            </Link>
          )}
        </div>

        {menuLimitReached && (
          <div className="mb-6">
            <PlanUpgradePrompt
              title="سقف منوهای پلن فعلی پر شده است"
              description="برای ایجاد منوی جدید، پلن اشتراک خود را ارتقا دهید."
            />
          </div>
        )}

        {/* Controls */}
        <div className="flex flex-wrap gap-2 mb-4">
          <div className="relative w-full sm:w-1/2">
            <Search
              size={18}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
            />
            <input
              type="text"
              placeholder="جستجو در منوها..."
              aria-label="جستجوی منوها"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-4 pr-10 py-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none text-sm text-stone-800 dark:text-stone-100"
            />
          </div>
        </div>

        {loadState === "loading" ? (
          <p className="text-center py-6 text-stone-500 dark:text-stone-400">
            در حال دریافت...
          </p>
        ) : loadState === "error" ? (
          <ErrorState
            error={lastError}
            message={loadErrorMessage(error, "دریافت منوها انجام نشد")}
            onRetry={reloadMenus}
          />
        ) : loadState === "empty" ? (
          <p className="text-center py-6 text-stone-500 dark:text-stone-400">
            منویی پیدا نشد
          </p>
        ) : (
          <>
            {loadState === "stale" && (
              <div className="mb-4">
                <StaleNotice onRetry={reloadMenus} />
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {menus.map((menu) => (
              <div
                key={menu.id}
                className="rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="font-semibold text-stone-900 dark:text-stone-100 truncate">
                      {menu.name}
                    </h2>
                    {menu.slug && (
                      <span
                        dir="ltr"
                        className="block text-xs text-stone-500 dark:text-stone-400 truncate"
                      >
                        /menu/{menu.slug}
                      </span>
                    )}
                  </div>
                  <Badge tone="info" className="shrink-0">
                    {themeLabel(menu.theme)}
                  </Badge>
                </div>
                <p className="mt-3 text-sm text-stone-600 dark:text-stone-300">
                  {formatNumber(menu.categoriesCount)} دسته ·{" "}
                  {formatNumber(menu.itemsCount)} آیتم
                </p>
                <div className="mt-4 flex items-center gap-1 border-t border-stone-100 dark:border-white/5 pt-3">
                  {menu.slug && (
                    <>
                      <Link
                        href={getPublicMenuUrl(menu.slug)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-2 rounded-lg text-stone-500 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-white/10 transition motion-reduce:transition-none"
                        aria-label="مشاهده منوی عمومی"
                        title="مشاهده منوی عمومی"
                      >
                        <Eye size={18} />
                      </Link>
                      <button
                        type="button"
                        className="p-2 rounded-lg text-stone-500 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-white/10 transition motion-reduce:transition-none cursor-pointer"
                        onClick={() => copyPublicLink(menu.id, menu.slug)}
                        aria-label="کپی لینک عمومی"
                        title="کپی لینک عمومی"
                      >
                        {copiedId === menu.id ? (
                          <Check size={18} />
                        ) : (
                          <Copy size={18} />
                        )}
                      </button>
                    </>
                  )}
                  <Link
                    href={`/dashboard/menus/${menu.id}/qr`}
                    className="p-2 rounded-lg text-stone-500 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-white/10 transition motion-reduce:transition-none"
                    aria-label="QR میزها"
                    title="QR میزها"
                  >
                    <QrCode size={18} />
                  </Link>
                  <Link
                    href={`/dashboard/menus/${menu.id}`}
                    className="p-2 rounded-lg text-ember-600 dark:text-ember-200 hover:bg-ember-500/10 transition motion-reduce:transition-none"
                    aria-label="ویرایش منو"
                    title="ویرایش"
                  >
                    <Edit size={18} />
                  </Link>
                  <button
                    type="button"
                    className="p-2 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 transition motion-reduce:transition-none cursor-pointer"
                    onClick={() => setSelectedMenuId(menu.id)}
                    aria-label="حذف منو"
                    title="حذف"
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              </div>
              ))}
            </div>
          </>
        )}

        <Pagination
          currentPage={safePage}
          totalPages={totalPages}
          onPageChange={(p) => setCurrentPage(p)}
        />
      </Card>
    </>
  );
}
