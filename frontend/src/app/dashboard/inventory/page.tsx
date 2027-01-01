"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ChevronDown,
  ChevronLeft,
  ClipboardList,
  Download,
  FileText,
  Package,
  Plus,
  Search,
  SlidersHorizontal,
  Upload,
  X,
} from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import {
  exportInventory,
  getExpiring,
  getInventoryItems,
  getLowStock,
  getValuation,
} from "@/store/inventory/action";
import {
  clearCurrent,
  type StockBatchType,
} from "@/store/inventory/inventorySlice";
import { formatNumber } from "@/libs/price";
import { isFeatureAllowed } from "@/store/subscription/format";
import PlanUpgradePrompt from "@/components/subscription/PlanUpgradePrompt";
import { notifyError, notifySuccess } from "@/libs/toast";
import ConfirmDialog from "@/components/ConfirmDialog";
import Modal from "@/components/Modal";
import Pagination from "@/components/dashboard/Pagination";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { ErrorState, StaleNotice } from "@/components/ErrorState";
import { cn } from "@/libs/utils";
import {
  classifyLoad,
  loadErrorMessage,
} from "@/features/dashboard/load-state";
import { InventoryItemForm } from "@/features/inventory/forms/InventoryItemForm";
import { ValuationSection } from "@/features/inventory/ValuationSection";
import {
  daysUntilExpiry,
  expiryTone,
  formatBaseQuantity,
  formatFaDateTime,
  inventoryListHeading,
  stockHealthBadge,
} from "@/features/inventory/stock";
import {
  canUseCapability,
  isOwnerRole,
} from "@/features/employee/capabilities";
import type { DsTone } from "@/libs/ds";

const PAGE_SIZE = 10;
const LIST_QUERY_STORAGE_KEY = "inventory-list-query";

type InventoryView = "items" | "alerts" | "valuation";

const TABS: { id: InventoryView; label: string }[] = [
  { id: "items", label: "کالاها" },
  { id: "alerts", label: "هشدارها" },
  { id: "valuation", label: "ارزش موجودی" },
];

const SHORTCUT_CLASS =
  "inline-flex min-h-11 items-center gap-2 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 px-4 py-2 text-sm text-stone-700 dark:text-stone-300 hover:border-ember-500 transition motion-reduce:transition-none";

const MENU_ITEM_CLASS =
  "flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-white/5 transition motion-reduce:transition-none";

const CHIP_CLASS =
  "inline-flex min-h-11 items-center gap-1 rounded-full border border-ember-500/30 bg-ember-100 px-3 text-sm text-ember-700 dark:bg-ember-500/15 dark:text-ember-100 transition motion-reduce:transition-none cursor-pointer";

/** Expiring batches also carry the item's base unit on the wire. */
type ExpiringBatch = StockBatchType & { itemBaseUnit?: string };

function parseView(value: string | null): InventoryView {
  return value === "alerts" || value === "valuation" ? value : "items";
}

function SkeletonRows() {
  return (
    <div className="space-y-2" aria-hidden="true">
      <span className="sr-only">در حال دریافت...</span>
      {[0, 1, 2, 3, 4].map((row) => (
        <div
          key={row}
          className="h-11 animate-pulse motion-reduce:animate-none rounded-xl bg-stone-100 dark:bg-white/5"
        />
      ))}
    </div>
  );
}

/**
 * The page's single H1, shared by the plan-gate branch, the ready view and
 * the Suspense fallback — only one branch ever mounts at a time, and
 * headings.spec counts heading tags in the source text.
 */
const pageTitle = (
  <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
    <Package size={20} className="text-ember-600 dark:text-ember-200" />
    انبارداری
  </h1>
);

function InventoryListContent() {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    items,
    itemsTotal,
    valuation,
    lowStock,
    expiring,
    pending,
    error,
    lastError,
  } = useAppSelector((state) => state.inventory);
  const user = useAppSelector((state) => state.user.user);
  const currentPlan = useAppSelector((state) => state.subscription.current);
  const inventoryAllowed =
    currentPlan === null || isFeatureAllowed(currentPlan.plan.limits, "inventory");
  const isOwner = isOwnerRole(user?.role);
  const canRead = canUseCapability(user, "inventory:read");

  const view = parseView(searchParams.get("view"));
  const qParam = searchParams.get("q") ?? "";
  const low = searchParams.get("low") === "1";
  const activeAll = searchParams.get("active") === "all";
  const pageValue = Number(searchParams.get("page"));
  const page =
    Number.isInteger(pageValue) && pageValue > 0 ? pageValue : 1;
  const focusId = searchParams.get("focus");
  const debouncedSearch = qParam.trim();

  const [searchInput, setSearchInput] = useState(qParam);
  const [showCreate, setShowCreate] = useState(false);
  const [createDirty, setCreateDirty] = useState(false);
  const [createUnknown, setCreateUnknown] = useState(false);
  const [showDiscard, setShowDiscard] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [draftLow, setDraftLow] = useState(false);
  const [draftActiveAll, setDraftActiveAll] = useState(false);
  const [lowError, setLowError] = useState<unknown>(null);
  const [lowLoading, setLowLoading] = useState(false);
  const [expError, setExpError] = useState<unknown>(null);
  const [expLoading, setExpLoading] = useState(false);
  const [valError, setValError] = useState<unknown>(null);
  const [valLoading, setValLoading] = useState(false);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  const toolsButtonRef = useRef<HTMLButtonElement>(null);
  const searchParamsRef = useRef(searchParams);
  searchParamsRef.current = searchParams;
  const restoredRef = useRef(false);

  const replaceParams = useCallback(
    (mutate: (params: URLSearchParams) => void) => {
      const params = new URLSearchParams(searchParamsRef.current.toString());
      mutate(params);
      const query = params.toString();
      router.replace(query ? `/dashboard/inventory?${query}` : "/dashboard/inventory", {
        scroll: false,
      });
    },
    [router],
  );

  /* Restore the last non-focus query once when the page opens bare. */
  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    if (searchParams.toString() !== "") return;
    try {
      const stored = window.sessionStorage.getItem(LIST_QUERY_STORAGE_KEY);
      if (stored) {
        router.replace(`/dashboard/inventory?${stored}`, { scroll: false });
      }
    } catch {
      // Session storage can be unavailable; the bare list is the fallback.
    }
  }, [router, searchParams]);

  /* Remember every non-focus query so a bare reopen restores it. */
  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("focus");
    try {
      window.sessionStorage.setItem(LIST_QUERY_STORAGE_KEY, params.toString());
    } catch {
      // See above: persistence is best-effort only.
    }
  }, [searchParams]);

  /* Keep the box in sync when the URL moves underneath it (back/forward, restore). */
  useEffect(() => {
    setSearchInput(qParam);
  }, [qParam]);

  /* Debounce typing into the URL; the fetch follows the URL param. */
  useEffect(() => {
    if (searchInput === qParam) return;
    const timer = setTimeout(() => {
      replaceParams((params) => {
        if (searchInput) params.set("q", searchInput);
        else params.delete("q");
        params.delete("page");
        params.delete("focus");
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput, qParam, replaceParams]);

  useEffect(() => {
    if (!inventoryAllowed) return;
    dispatch(clearCurrent());
  }, [dispatch, inventoryAllowed]);

  useEffect(() => {
    if (!inventoryAllowed || view !== "items") return;
    dispatch(
      getInventoryItems({
        search: debouncedSearch || undefined,
        lowStock: low || undefined,
        includeInactive: activeAll || undefined,
        page,
        limit: PAGE_SIZE,
      }),
    );
  }, [dispatch, view, debouncedSearch, low, activeAll, page, inventoryAllowed]);

  /* A restored/manual page past the end (items deleted since) clamps back
     to the last page instead of rendering an impossible range. */
  useEffect(() => {
    if (view !== "items" || pending || itemsTotal === 0) return;
    const lastPage = Math.ceil(itemsTotal / PAGE_SIZE);
    if (page > lastPage) {
      replaceParams((params) => params.set("page", String(lastPage)));
    }
  }, [view, pending, itemsTotal, page, replaceParams]);

  const loadLowStock = useCallback(() => {
    setLowLoading(true);
    setLowError(null);
    dispatch(getLowStock())
      .unwrap()
      .catch((err: unknown) => setLowError(err))
      .finally(() => setLowLoading(false));
  }, [dispatch]);

  const loadExpiring = useCallback(() => {
    setExpLoading(true);
    setExpError(null);
    dispatch(getExpiring(30))
      .unwrap()
      .catch((err: unknown) => setExpError(err))
      .finally(() => setExpLoading(false));
  }, [dispatch]);

  const loadValuation = useCallback(() => {
    setValLoading(true);
    setValError(null);
    dispatch(getValuation())
      .unwrap()
      .catch((err: unknown) => setValError(err))
      .finally(() => setValLoading(false));
  }, [dispatch]);

  useEffect(() => {
    if (!inventoryAllowed || view !== "alerts") return;
    loadLowStock();
    loadExpiring();
  }, [inventoryAllowed, view, loadLowStock, loadExpiring]);

  useEffect(() => {
    if (!inventoryAllowed || view !== "valuation") return;
    loadValuation();
  }, [inventoryAllowed, view, loadValuation]);

  const listState = classifyLoad({ pending, error, count: items.length });

  /* One-shot row focus: land on the row, then drop the param. */
  useEffect(() => {
    if (!focusId || !inventoryAllowed || view !== "items") return;
    if (listState === "loading") return;
    if (/^[A-Za-z0-9_-]+$/.test(focusId)) {
      const nodes = document.querySelectorAll<HTMLElement>(
        `[id="inventory-row-${focusId}"]`,
      );
      const visible =
        Array.from(nodes).find((el) => el.getBoundingClientRect().width > 0) ??
        nodes[0];
      if (visible) {
        visible.scrollIntoView({ block: "center" });
        visible.focus({ preventScroll: true });
      }
    }
    replaceParams((params) => params.delete("focus"));
  }, [focusId, inventoryAllowed, view, listState, replaceParams]);

  /* Tools dropdown: outside click and Escape both close it. */
  useEffect(() => {
    if (!toolsOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (toolsRef.current && !toolsRef.current.contains(event.target as Node)) {
        setToolsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setToolsOpen(false);
        toolsButtonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [toolsOpen]);

  const reloadItems = useCallback(() => {
    dispatch(
      getInventoryItems({
        search: debouncedSearch || undefined,
        lowStock: low || undefined,
        includeInactive: activeAll || undefined,
        page,
        limit: PAGE_SIZE,
      }),
    );
  }, [dispatch, debouncedSearch, low, activeAll, page]);

  const tabHref = (tab: InventoryView) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("focus");
    if (tab === "items") params.delete("view");
    else params.set("view", tab);
    const query = params.toString();
    return query ? `/dashboard/inventory?${query}` : "/dashboard/inventory";
  };

  const handlePageChange = (nextPage: number) => {
    replaceParams((params) => {
      if (nextPage <= 1) params.delete("page");
      else params.set("page", String(nextPage));
      params.delete("focus");
    });
    headingRef.current?.scrollIntoView({ block: "start" });
    headingRef.current?.focus({ preventScroll: true });
  };

  const clearSearch = () => {
    setSearchInput("");
    replaceParams((params) => {
      params.delete("q");
      params.delete("page");
      params.delete("focus");
    });
    searchRef.current?.focus();
  };

  const clearSearchAndFilters = () => {
    setSearchInput("");
    replaceParams((params) => {
      params.delete("q");
      params.delete("low");
      params.delete("active");
      params.delete("page");
      params.delete("focus");
    });
  };

  const openFilters = () => {
    setDraftLow(low);
    setDraftActiveAll(activeAll);
    setShowFilters(true);
  };

  const applyFilters = () => {
    replaceParams((params) => {
      if (draftLow) params.set("low", "1");
      else params.delete("low");
      if (draftActiveAll) params.set("active", "all");
      else params.delete("active");
      params.delete("page");
      params.delete("focus");
    });
    setShowFilters(false);
  };

  const resetFilterDraft = () => {
    setDraftLow(false);
    setDraftActiveAll(false);
  };

  const handleExport = () => {
    if (exporting) return;
    setExporting(true);
    setToolsOpen(false);
    dispatch(exportInventory())
      .unwrap()
      .then((blob) => {
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = "inventory-export.csv";
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        notifySuccess("فایل خروجی دانلود شد");
      })
      .catch((err) => notifyError(err))
      .finally(() => setExporting(false));
  };

  const requestCloseCreate = () => {
    // After an unknown submit outcome the item may already exist, so the
    // "not saved" premise of the discard confirm would be false: close direct.
    if (createDirty && !createUnknown) setShowDiscard(true);
    else {
      setCreateUnknown(false);
      setShowCreate(false);
    }
  };

  const handleCreated = (id: string) => {
    setCreateUnknown(false);
    setCreateDirty(false);
    setShowCreate(false);
    if (id) router.push(`/dashboard/inventory/${id}?created=1`);
  };

  const confirmDiscard = () => {
    setShowDiscard(false);
    setCreateDirty(false);
    setShowCreate(false);
  };

  const totalPages = Math.max(1, Math.ceil(itemsTotal / PAGE_SIZE));
  const appliedFilterCount = (low ? 1 : 0) + (activeAll ? 1 : 0);
  const hasActiveFilters = Boolean(debouncedSearch) || low || activeAll;
  const rangeFrom =
    itemsTotal === 0
      ? 0
      : Math.min((page - 1) * PAGE_SIZE + 1, itemsTotal);
  const rangeTo = Math.min(page * PAGE_SIZE, itemsTotal);

  const itemBadge = (
    item: (typeof items)[number],
  ): { label: string; tone: DsTone } | null =>
    stockHealthBadge(item) ??
    (!item.isActive ? { label: "غیرفعال", tone: "neutral" as const } : null);

  const expiryBadge = (expiryDate: string | null) => {
    const tone = expiryTone(daysUntilExpiry(expiryDate));
    const label =
      tone === "danger"
        ? "منقضی‌شده"
        : tone === "warning"
          ? "نزدیک به انقضا"
          : "تازه";
    return { tone, label };
  };

  if (!inventoryAllowed) {
    return (
      <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
        {pageTitle}
        <PlanUpgradePrompt
          title="انبارداری در پلن فعلی شما فعال نیست"
          description="برای استفاده از امکانات انبار، پلن اشتراک خود را ارتقا دهید."
        />
      </div>
    );
  }

  return (
    <>
      <Modal
        isOpen={isOwner && showCreate}
        onClose={requestCloseCreate}
        title="افزودن کالا"
        maxWidth="max-w-md"
        mobileFullPage
      >
        <InventoryItemForm
          onClose={requestCloseCreate}
          onCreated={handleCreated}
          onDirtyChange={setCreateDirty}
          onUnknownChange={setCreateUnknown}
        />
      </Modal>
      <ConfirmDialog
        isOpen={showDiscard}
        title="خروج بدون ذخیره؟"
        description="تغییرات این فرم ذخیره نشده است."
        confirmText="خروج بدون ذخیره"
        cancelText="ادامهٔ ویرایش"
        tone="destructive"
        onConfirm={confirmDiscard}
        onCancel={() => setShowDiscard(false)}
      />
      <Modal
        isOpen={showFilters}
        onClose={() => setShowFilters(false)}
        title="فیلترها"
        maxWidth="max-w-md"
        mobileSheet
      >
        <div className="space-y-4">
          <div className="space-y-1">
            <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
              وضعیت کالا
            </p>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-stone-700 dark:text-stone-300">
              <input
                type="radio"
                name="inventory-active-filter"
                className="h-4 w-4 accent-ember-500"
                checked={!draftActiveAll}
                onChange={() => setDraftActiveAll(false)}
              />
              فعال
            </label>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-stone-700 dark:text-stone-300">
              <input
                type="radio"
                name="inventory-active-filter"
                className="h-4 w-4 accent-ember-500"
                checked={draftActiveAll}
                onChange={() => setDraftActiveAll(true)}
              />
              همه کالاها
            </label>
          </div>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-stone-700 dark:text-stone-300">
            <input
              type="checkbox"
              className="h-4 w-4 accent-ember-500"
              checked={draftLow}
              onChange={(event) => setDraftLow(event.target.checked)}
            />
            فقط کم‌موجودی
          </label>
          <div className="flex flex-wrap justify-end gap-2 border-t border-stone-200 dark:border-white/10 pt-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11"
              onClick={resetFilterDraft}
            >
              پاک‌کردن فیلترها
            </Button>
            <Button
              type="button"
              size="sm"
              className="min-h-11"
              onClick={applyFilters}
            >
              اعمال فیلترها
            </Button>
          </div>
        </div>
      </Modal>

      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {pageTitle}
          {isOwner && (
            <Button
              type="button"
              className="min-h-11 w-full gap-2 sm:w-auto"
              onClick={() => setShowCreate(true)}
            >
              <Plus size={18} />
              افزودن کالا
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/dashboard/inventory/counts" className={SHORTCUT_CLASS}>
            <ClipboardList size={16} />
            شمارش انبار
          </Link>
          {(isOwner || canRead) && (
          <div ref={toolsRef} className="relative">
            <button
              ref={toolsButtonRef}
              type="button"
              aria-haspopup="menu"
              aria-expanded={toolsOpen}
              onClick={() => setToolsOpen((open) => !open)}
              className={`${SHORTCUT_CLASS} cursor-pointer`}
            >
              ابزارهای انبار
              <ChevronDown
                size={16}
                aria-hidden="true"
                className={`transition motion-reduce:transition-none ${toolsOpen ? "rotate-180" : ""}`}
              />
            </button>
            {toolsOpen && (
              <div
                role="menu"
                aria-label="ابزارهای انبار"
                className="absolute start-0 top-full z-30 mt-1 min-w-56 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 p-1 shadow-lg"
              >
                {isOwner && (
                  <Link
                    role="menuitem"
                    href="/dashboard/inventory/import"
                    onClick={() => setToolsOpen(false)}
                    className={MENU_ITEM_CLASS}
                  >
                    <Upload size={16} />
                    ورود کالاها از فایل
                  </Link>
                )}
                {canRead && (
                  <button
                    role="menuitem"
                    type="button"
                    disabled={exporting}
                    onClick={handleExport}
                    className={`${MENU_ITEM_CLASS} w-full cursor-pointer text-start disabled:opacity-50`}
                  >
                    <Download size={16} />
                    {exporting ? "لطفا صبر کنید..." : "دریافت خروجی CSV"}
                  </button>
                )}
              </div>
            )}
          </div>
          )}
          {canRead && (
            <Link href="/dashboard/stock-proposals" className={SHORTCUT_CLASS}>
              <FileText size={16} />
              درخواست‌های تغییر موجودی
            </Link>
          )}
        </div>

        <nav
          aria-label="بخش‌های انبار"
          className="flex w-fit max-w-full flex-wrap gap-1 rounded-full border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 p-1"
        >
          {TABS.map((tab) => (
            <Link
              key={tab.id}
              href={tabHref(tab.id)}
              aria-current={view === tab.id ? "page" : undefined}
              className={cn(
                "inline-flex min-h-11 items-center rounded-full px-4 text-sm font-medium transition motion-reduce:transition-none",
                view === tab.id
                  ? "bg-ember-500 text-white"
                  : "text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/10",
              )}
            >
              {tab.label}
            </Link>
          ))}
        </nav>

        {view === "valuation" ? (
          <ValuationSection
            valuation={valuation}
            pending={valLoading}
            error={valError ?? undefined}
            onRetry={loadValuation}
          />
        ) : (
          <Card>
            {view === "items" ? (
              <>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex w-full flex-col gap-1 sm:w-auto sm:min-w-52 sm:flex-1">
                    <label
                      htmlFor="inventory-search"
                      className="text-sm font-medium text-stone-700 dark:text-stone-300"
                    >
                      جست‌وجوی کالا
                    </label>
                    <div className="relative">
                      <Search
                        size={18}
                        className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-stone-400 dark:text-stone-500"
                      />
                      <input
                        ref={searchRef}
                        id="inventory-search"
                        type="text"
                        placeholder="مثلاً چای ماسالا"
                        maxLength={120}
                        value={searchInput}
                        onChange={(event) => setSearchInput(event.target.value)}
                        className="min-h-11 w-full rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 ps-10 pe-11 py-2 text-sm text-stone-800 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-ember-500"
                      />
                      {searchInput !== "" && (
                        <button
                          type="button"
                          aria-label="پاک‌کردن جست‌وجو"
                          onClick={clearSearch}
                          className="absolute end-1 top-1/2 grid min-h-11 w-11 -translate-y-1/2 cursor-pointer place-items-center rounded-lg text-stone-500 dark:text-stone-400 transition motion-reduce:transition-none hover:bg-stone-100 dark:hover:bg-white/10"
                        >
                          <X size={18} />
                        </button>
                      )}
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 gap-2"
                    onClick={openFilters}
                  >
                    <SlidersHorizontal size={16} />
                    فیلتر
                    {appliedFilterCount > 0 && (
                      <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-ember-500 px-1 text-xs font-semibold text-white">
                        {formatNumber(appliedFilterCount)}
                      </span>
                    )}
                  </Button>
                </div>

                {(low || activeAll) && (
                  <div
                    className="mt-3 flex flex-wrap gap-2"
                    aria-label="فیلترهای فعال"
                  >
                    {low && (
                      <button
                        type="button"
                        aria-label="حذف فیلتر فقط کم‌موجودی"
                        onClick={() =>
                          replaceParams((params) => {
                            params.delete("low");
                            params.delete("page");
                            params.delete("focus");
                          })
                        }
                        className={CHIP_CLASS}
                      >
                        فقط کم‌موجودی
                        <X size={14} aria-hidden="true" />
                      </button>
                    )}
                    {activeAll && (
                      <button
                        type="button"
                        aria-label="حذف فیلتر همه کالاها"
                        onClick={() =>
                          replaceParams((params) => {
                            params.delete("active");
                            params.delete("page");
                            params.delete("focus");
                          })
                        }
                        className={CHIP_CLASS}
                      >
                        همه کالاها
                        <X size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}

                <div className="mb-4 mt-5">
                  <h2
                    ref={headingRef}
                    tabIndex={-1}
                    className="-mx-1 rounded-lg px-1 text-base font-bold text-stone-900 outline-none focus:ring-2 focus:ring-ember-500/50 dark:text-stone-100"
                  >
                    {inventoryListHeading({
                      lowStock: low,
                      includeInactive: activeAll,
                    })}
                    {listState !== "loading" && (
                      <span
                        role="status"
                        className="ms-2 text-sm font-normal text-stone-500 dark:text-stone-400"
                      >
                        {formatNumber(itemsTotal)} کالا
                      </span>
                    )}
                  </h2>
                </div>

                {listState === "stale" && (
                  <div className="mb-4">
                    <StaleNotice onRetry={reloadItems} />
                  </div>
                )}

                <div aria-busy={listState === "loading" || undefined}>
                  {listState === "loading" ? (
                    <SkeletonRows />
                  ) : listState === "error" ? (
                    <ErrorState
                      error={lastError}
                      message={loadErrorMessage(
                        error,
                        "فهرست کالاها بارگیری نشد.",
                      )}
                      onRetry={reloadItems}
                    />
                  ) : items.length === 0 ? (
                    <div className="space-y-3 py-8 text-center">
                      <p className="text-sm text-stone-500 dark:text-stone-400">
                        {hasActiveFilters
                          ? "کالایی با این جست‌وجو یا فیلتر پیدا نشد."
                          : "هنوز کالایی ثبت نشده است."}
                      </p>
                      {hasActiveFilters ? (
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11"
                          onClick={clearSearchAndFilters}
                        >
                          پاک‌کردن جست‌وجو و فیلترها
                        </Button>
                      ) : (
                        isOwner && (
                          <Button
                            type="button"
                            className="min-h-11"
                            onClick={() => setShowCreate(true)}
                          >
                            افزودن اولین کالا
                          </Button>
                        )
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="hidden overflow-x-auto md:block">
                        <table className="w-full text-sm text-right">
                          <thead className="border-b border-stone-200 text-xs uppercase text-stone-500 dark:border-white/10 dark:text-stone-400">
                            <tr>
                              <th className="px-4 py-3">کالا</th>
                              <th className="px-4 py-3 text-center">موجودی</th>
                              <th className="px-4 py-3 text-center">وضعیت</th>
                            </tr>
                          </thead>
                          <tbody>
                            {items.map((item) => {
                              const badge = itemBadge(item);
                              return (
                                <tr
                                  key={item._id}
                                  id={`inventory-row-${item._id}`}
                                  tabIndex={-1}
                                  className="border-b border-stone-100 outline-none transition-colors motion-reduce:transition-none hover:bg-stone-50 focus:bg-stone-50 dark:border-white/5 dark:hover:bg-white/5 dark:focus:bg-white/5"
                                >
                                  <td className="px-4 py-2">
                                    <Link
                                      href={`/dashboard/inventory/${item._id}`}
                                      className="flex min-h-11 items-center font-medium text-stone-900 transition motion-reduce:transition-none hover:text-ember-600 dark:text-stone-100 dark:hover:text-ember-200"
                                    >
                                      <span className="min-w-0 break-words">
                                        {item.name}
                                      </span>
                                    </Link>
                                  </td>
                                  <td className="whitespace-nowrap px-4 py-3 text-center font-semibold text-stone-900 dark:text-stone-100">
                                    {formatBaseQuantity(
                                      item.currentStock,
                                      item.baseUnit,
                                    )}
                                  </td>
                                  <td className="px-4 py-3 text-center">
                                    {badge && (
                                      <Badge tone={badge.tone}>
                                        {badge.label}
                                      </Badge>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <div className="md:hidden">
                        {items.map((item) => {
                          const badge = itemBadge(item);
                          return (
                            <div
                              key={item._id}
                              id={`inventory-row-${item._id}`}
                              tabIndex={-1}
                              className="border-b border-stone-100 outline-none focus:bg-stone-50 dark:border-white/5 dark:focus:bg-white/5"
                            >
                              <Link
                                href={`/dashboard/inventory/${item._id}`}
                                className="flex min-h-11 flex-col justify-center gap-1 p-3 transition motion-reduce:transition-none"
                              >
                                <span className="flex items-center justify-between gap-2">
                                  <span className="min-w-0 break-words font-medium text-stone-900 dark:text-stone-100">
                                    {item.name}
                                  </span>
                                  <ChevronLeft
                                    size={18}
                                    aria-hidden="true"
                                    className="shrink-0 text-stone-400 dark:text-stone-500"
                                  />
                                </span>
                                <span className="flex flex-wrap items-center gap-2 text-sm text-stone-600 dark:text-stone-300">
                                  <span>
                                    {formatBaseQuantity(
                                      item.currentStock,
                                      item.baseUnit,
                                    )}
                                  </span>
                                  {badge && (
                                    <Badge tone={badge.tone}>
                                      {badge.label}
                                    </Badge>
                                  )}
                                </span>
                              </Link>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>

                <Pagination
                  currentPage={page}
                  totalPages={totalPages}
                  onPageChange={handlePageChange}
                />
                {itemsTotal > 0 && (
                  <p className="mt-3 text-center text-xs text-stone-500 dark:text-stone-400">
                    نمایش {formatNumber(rangeFrom)} تا{" "}
                    {formatNumber(rangeTo)} از {formatNumber(itemsTotal)}
                  </p>
                )}
              </>
            ) : (
              <div className="space-y-6">
                {!(lowLoading || expLoading) && (
                  <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-stone-600 dark:text-stone-300">
                    <a
                      href="#alerts-low"
                      className="font-medium text-ember-700 underline-offset-4 transition motion-reduce:transition-none hover:underline dark:text-ember-200"
                    >
                      کم‌موجودی: {formatNumber(lowStock.length)} کالا
                    </a>
                    <a
                      href="#alerts-expiring"
                      className="font-medium text-ember-700 underline-offset-4 transition motion-reduce:transition-none hover:underline dark:text-ember-200"
                    >
                      نزدیک به انقضا (۳۰ روز): {formatNumber(expiring.length)}{" "}
                      سری
                    </a>
                  </p>
                )}

                <section
                  id="alerts-low"
                  aria-labelledby="alerts-low-title"
                  className="scroll-mt-4"
                >
                  <h2
                    id="alerts-low-title"
                    className="mb-3 text-base font-bold text-stone-900 dark:text-stone-100"
                  >
                    کم‌موجودی
                  </h2>
                  {lowLoading && lowStock.length === 0 ? (
                    <SkeletonRows />
                  ) : lowError && lowStock.length === 0 ? (
                    <ErrorState
                      compact
                      error={lowError}
                      message={loadErrorMessage(
                        lowError,
                        "دریافت کالاهای کم‌موجود انجام نشد.",
                      )}
                      onRetry={loadLowStock}
                    />
                  ) : lowStock.length === 0 ? (
                    <p className="rounded-xl border border-stone-200 px-3 py-4 text-center text-sm text-stone-500 dark:border-white/10 dark:text-stone-400">
                      کالای کم‌موجودی پیدا نشد.
                    </p>
                  ) : (
                    <>
                      {lowError && (
                        <div className="mb-3">
                          <StaleNotice onRetry={loadLowStock} />
                        </div>
                      )}
                      <div className="hidden overflow-x-auto md:block">
                        <table className="w-full text-sm text-right">
                          <thead className="border-b border-stone-200 text-xs uppercase text-stone-500 dark:border-white/10 dark:text-stone-400">
                            <tr>
                              <th className="px-4 py-3">کالا</th>
                              <th className="px-4 py-3 text-center">موجودی</th>
                              <th className="px-4 py-3 text-center">
                                حد هشدار
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {lowStock.map((item) => (
                              <tr
                                key={item._id}
                                className="border-b border-stone-100 transition-colors motion-reduce:transition-none hover:bg-stone-50 dark:border-white/5 dark:hover:bg-white/5"
                              >
                                <td className="px-4 py-2">
                                  <Link
                                    href={`/dashboard/inventory/${item._id}`}
                                    className="flex min-h-11 items-center font-medium text-stone-900 transition motion-reduce:transition-none hover:text-ember-600 dark:text-stone-100 dark:hover:text-ember-200"
                                  >
                                    <span className="min-w-0 break-words">
                                      {item.name}
                                    </span>
                                  </Link>
                                </td>
                                <td className="whitespace-nowrap px-4 py-3 text-center font-semibold text-stone-900 dark:text-stone-100">
                                  {formatBaseQuantity(
                                    item.currentStock,
                                    item.baseUnit,
                                  )}
                                </td>
                                <td className="whitespace-nowrap px-4 py-3 text-center text-stone-600 dark:text-stone-300">
                                  حد هشدار:{" "}
                                  {formatBaseQuantity(
                                    item.minStock,
                                    item.baseUnit,
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="md:hidden">
                        {lowStock.map((item) => (
                          <Link
                            key={item._id}
                            href={`/dashboard/inventory/${item._id}`}
                            className="flex min-h-11 flex-col justify-center gap-1 border-b border-stone-100 p-3 transition motion-reduce:transition-none dark:border-white/5"
                          >
                            <span className="flex items-center justify-between gap-2">
                              <span className="min-w-0 break-words font-medium text-stone-900 dark:text-stone-100">
                                {item.name}
                              </span>
                              <ChevronLeft
                                size={18}
                                aria-hidden="true"
                                className="shrink-0 text-stone-400 dark:text-stone-500"
                              />
                            </span>
                            <span className="text-sm text-stone-600 dark:text-stone-300">
                              {formatBaseQuantity(
                                item.currentStock,
                                item.baseUnit,
                              )}{" "}
                              • حد هشدار:{" "}
                              {formatBaseQuantity(item.minStock, item.baseUnit)}
                            </span>
                          </Link>
                        ))}
                      </div>
                    </>
                  )}
                </section>

                <section
                  id="alerts-expiring"
                  aria-labelledby="alerts-expiring-title"
                  className="scroll-mt-4"
                >
                  <h2
                    id="alerts-expiring-title"
                    className="mb-3 text-base font-bold text-stone-900 dark:text-stone-100"
                  >
                    نزدیک به انقضا
                  </h2>
                  {expLoading && expiring.length === 0 ? (
                    <SkeletonRows />
                  ) : expError && expiring.length === 0 ? (
                    <ErrorState
                      compact
                      error={expError}
                      message={loadErrorMessage(
                        expError,
                        "دریافت سری‌های نزدیک به انقضا انجام نشد.",
                      )}
                      onRetry={loadExpiring}
                    />
                  ) : expiring.length === 0 ? (
                    <p className="rounded-xl border border-stone-200 px-3 py-4 text-center text-sm text-stone-500 dark:border-white/10 dark:text-stone-400">
                      در این بازه سری نزدیک به انقضا پیدا نشد.
                    </p>
                  ) : (
                    <>
                      {expError && (
                        <div className="mb-3">
                          <StaleNotice onRetry={loadExpiring} />
                        </div>
                      )}
                      <div className="divide-y divide-stone-100 rounded-xl border border-stone-200 dark:divide-white/5 dark:border-white/10">
                        {expiring.map((batch) => {
                          const badge = expiryBadge(batch.expiryDate);
                          const itemBaseUnit =
                            (batch as ExpiringBatch).itemBaseUnit ?? "";
                          return (
                            <Link
                              key={batch._id}
                              href={`/dashboard/inventory/${batch.itemId}#batch-${batch._id}`}
                              className="flex min-h-11 flex-wrap items-center justify-between gap-2 p-3 transition motion-reduce:transition-none"
                            >
                              <span className="flex min-w-0 flex-col gap-1">
                                <span className="break-words font-medium text-stone-900 dark:text-stone-100">
                                  {batch.itemName ?? "کالا"}
                                </span>
                                <span className="text-xs text-stone-500 dark:text-stone-400">
                                  {batch.batchNumber || "سری"} • مانده:{" "}
                                  {formatBaseQuantity(
                                    batch.remainingQty,
                                    itemBaseUnit,
                                  )}
                                </span>
                              </span>
                              <span className="flex flex-wrap items-center gap-2">
                                <span className="text-xs text-stone-500 dark:text-stone-400">
                                  {formatFaDateTime(batch.expiryDate)}
                                </span>
                                <Badge tone={badge.tone}>{badge.label}</Badge>
                              </span>
                            </Link>
                          );
                        })}
                      </div>
                    </>
                  )}
                </section>
              </div>
            )}
          </Card>
        )}
      </div>
    </>
  );
}

export default function InventoryListPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          {pageTitle}
          <Card>
            <p className="py-6 text-center text-sm text-stone-500 dark:text-stone-400">
              در حال دریافت...
            </p>
          </Card>
        </div>
      }
    >
      <InventoryListContent />
    </Suspense>
  );
}
