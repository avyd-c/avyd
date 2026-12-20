"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, EyeOff, RefreshCw, Star } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { getMenu, getMenus } from "@/store/menu/action";
import {
  fetchItemRatings,
  updateRatingVisibility,
} from "@/store/rating/action";
import type { RatingEntry } from "@/features/rating/schemas";
import {
  RATING_NOTICE_STORAGE_KEY,
  countReviewsAfter,
  readRatingNoticePrefs,
  serializeRatingNoticePrefs,
} from "@/features/rating/new-reviews";
import { formatFaDateTime } from "@/features/order/constants";
import { formatNumber } from "@/libs/price";
import { notifyError, notifySuccess } from "@/libs/toast";
import { cn } from "@/libs/utils";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";

type PageState = "loading" | "ready" | "error";

function Stars({ value }: { value: number }) {
  return (
    <span className="flex items-center gap-0.5" aria-label={`${formatNumber(value)} از ۵`}>
      {[1, 2, 3, 4, 5].map((v) => (
        <Star
          key={v}
          size={14}
          className={cn(
            v <= value
              ? "text-amber-400 dark:text-amber-300"
              : "text-stone-300 dark:text-stone-600"
          )}
          fill="currentColor"
        />
      ))}
    </span>
  );
}

export default function RatingsManagePage() {
  const dispatch = useAppDispatch();
  const role = useAppSelector((s) => s.user.user?.role);
  const menus = useAppSelector((s) => s.menu.menus ?? []);
  const menuPending = useAppSelector((s) => s.menu.pending);
  const menuError = useAppSelector((s) => s.menu.error);
  const detail = useAppSelector((s) => s.menu.menu);
  const aggregates = useAppSelector((s) => s.rating.byItemId);

  const [menuId, setMenuId] = useState("");
  const [pageState, setPageState] = useState<PageState>("loading");
  const [togglingId, setTogglingId] = useState<string | null>(null);
  // "New reviews" is a per-browser preference and baseline (ratings have no
  // server read/unread flag). The toggle lives here so review notices stay in
  // the reviews section instead of the messages inbox.
  const [noticeEnabled, setNoticeEnabled] = useState(true);
  // Counts are keyed by menu id: visiting one menu never swallows the news of
  // another.
  const [newCountByMenu, setNewCountByMenu] = useState<Record<string, number>>(
    {}
  );
  const computedMenus = useRef<Set<string>>(new Set());

  useEffect(() => {
    dispatch(getMenus({ page: 1, limit: 50 }));
  }, [dispatch]);

  useEffect(() => {
    if (!menuId && menus.length > 0) setMenuId(menus[0].id);
  }, [menuId, menus]);

  useEffect(() => {
    if (menuId) dispatch(getMenu(menuId));
  }, [dispatch, menuId]);

  const items = useMemo(() => {
    if (!detail || detail.id !== menuId) return [];
    return (detail.categories ?? []).flatMap((c) =>
      (c.items ?? []).map((i) => ({ ...i, categoryName: c.name }))
    );
  }, [detail, menuId]);

  const itemsKey = useMemo(() => items.map((i) => i.id).join(","), [items]);
  const detailReady = !!detail && detail.id === menuId;

  const reviewEntries = useMemo(
    () => items.flatMap((item) => aggregates[item.id]?.items ?? []),
    [items, aggregates]
  );

  // Restore the saved choice on mount; SSR keeps the default so the first
  // paint is deterministic.
  useEffect(() => {
    try {
      setNoticeEnabled(
        readRatingNoticePrefs(
          window.localStorage.getItem(RATING_NOTICE_STORAGE_KEY)
        ).showNewNotice
      );
    } catch {
      // Private-mode reads fail; the default stays in memory.
    }
  }, []);

  // Once the ratings read settles, count the reviews that arrived since this
  // menu's last visit and move only that menu's baseline forward. Computed
  // once per menu per mount: hiding a review refetches the aggregates but must
  // not re-count them.
  useEffect(() => {
    if (
      (role !== "user" && role !== "admin") ||
      pageState !== "ready" ||
      !menuId
    ) {
      return;
    }
    if (computedMenus.current.has(menuId)) return;
    computedMenus.current.add(menuId);
    try {
      const prefs = readRatingNoticePrefs(
        window.localStorage.getItem(RATING_NOTICE_STORAGE_KEY)
      );
      setNewCountByMenu((prev) => ({
        ...prev,
        [menuId]: countReviewsAfter(
          reviewEntries,
          prefs.lastSeenByMenu[menuId] ?? null
        ),
      }));
      window.localStorage.setItem(
        RATING_NOTICE_STORAGE_KEY,
        serializeRatingNoticePrefs({
          ...prefs,
          lastSeenByMenu: {
            ...prefs.lastSeenByMenu,
            [menuId]: new Date().toISOString(),
          },
        })
      );
    } catch {
      // Private-mode writes fail; the notice simply does not persist.
    }
  }, [role, pageState, reviewEntries, menuId]);

  const newReviewCount = newCountByMenu[menuId] ?? 0;

  // A failed menus/detail read otherwise leaves pageState "loading" forever:
  // the detailReady effect below early-returns and nothing else drives it.
  useEffect(() => {
    if (menuPending || !menuError) return;
    if (menus.length === 0 || (menuId && !detailReady)) {
      setPageState("error");
    }
  }, [menuPending, menuError, menus.length, menuId, detailReady]);

  useEffect(() => {
    if (!detailReady) return;
    if (items.length === 0) {
      setPageState("ready");
      return;
    }
    setPageState("loading");
    let cancelled = false;
    Promise.all(
      items.map((i) => dispatch(fetchItemRatings(i.id)).unwrap())
    )
      .then(() => {
        if (!cancelled) setPageState("ready");
      })
      .catch(() => {
        if (!cancelled) setPageState("error");
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, detailReady, itemsKey]);

  // The employee notice and the owner view never render together; one heading
  // literal keeps the route at exactly one H1 whichever branch renders.
  const pageTitle = (
    <h1 className="text-2xl md:text-3xl font-bold text-stone-900 dark:text-stone-100">
      امتیازها
    </h1>
  );

  if (role === "employee") {
    return (
      <Card>
        {pageTitle}
        <p className="text-stone-500 dark:text-stone-400 mt-1 text-sm">
          این صفحه فقط برای مالک است.
        </p>
      </Card>
    );
  }

  const retry = () => {
    if (menuId) dispatch(getMenu(menuId));
    if (items.length > 0) {
      setPageState("loading");
      Promise.all(items.map((i) => dispatch(fetchItemRatings(i.id)).unwrap()))
        .then(() => setPageState("ready"))
        .catch(() => {
          setPageState("error");
          notifyError("دریافت نظرها انجام نشد");
        });
    }
  };

  const toggle = (itemId: string, entry: RatingEntry) => {
    if (!entry.id || togglingId) return;
    const next = !(entry.visible ?? true);
    setTogglingId(entry.id);
    dispatch(updateRatingVisibility({ id: entry.id, visible: next }))
      .unwrap()
      .then((res) => {
        notifySuccess(
          (res as { message?: string })?.message,
          next ? "نظر نمایش داده شد" : "نظر مخفی شد"
        );
        return dispatch(fetchItemRatings(itemId)).unwrap();
      })
      .catch((err) => notifyError(err, "تغییر وضعیت نمایش انجام نشد"))
      .finally(() => setTogglingId(null));
  };

  const toggleNotice = () => {
    const next = !noticeEnabled;
    setNoticeEnabled(next);
    if (typeof window === "undefined") return;
    try {
      const prefs = readRatingNoticePrefs(
        window.localStorage.getItem(RATING_NOTICE_STORAGE_KEY)
      );
      window.localStorage.setItem(
        RATING_NOTICE_STORAGE_KEY,
        serializeRatingNoticePrefs({ ...prefs, showNewNotice: next })
      );
    } catch {
      // Keep the in-memory choice when storage is unavailable.
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        {pageTitle}
        <p className="text-stone-500 dark:text-stone-400 mt-1 text-sm">
          نظرهای مشتریان به‌تفکیک آیتم — مخفی‌کردن یک نظر آن را از منوی عمومی
          حذف می‌کند و دوباره می‌توان آن را نمایش داد.
        </p>
        <div className="mt-4 flex flex-col gap-3">
          <label className="flex items-center justify-between gap-3 flex-wrap text-sm font-medium text-stone-700 dark:text-stone-300">
            <span>نمایش اعلان نظر جدید</span>
            <input
              type="checkbox"
              checked={noticeEnabled}
              onChange={toggleNotice}
              className="w-4 h-4 accent-ember-500 cursor-pointer"
            />
          </label>
          {noticeEnabled && newReviewCount > 0 && (
            <p className="rounded-xl border border-ember-500/30 dark:border-ember-500/40 bg-ember-50 dark:bg-ember-500/10 px-4 py-3 text-sm text-ember-700 dark:text-ember-100">
              {formatNumber(newReviewCount)} نظر جدید از آخرین بازدید شما ثبت شده است.
            </p>
          )}
        </div>
        {menus.length > 1 && (
          <div className="mt-4">
            <label
              htmlFor="ratings-menu-filter"
              className="text-sm font-medium text-stone-700 dark:text-stone-300"
            >
              منو
            </label>
            <select
              id="ratings-menu-filter"
              value={menuId}
              onChange={(e) => setMenuId(e.target.value)}
              className="mt-1 w-full sm:w-64 py-2 px-3 rounded-xl border border-stone-200 dark:border-white/10 bg-white dark:bg-night-800 focus:ring-2 focus:ring-ember-500 focus:outline-none transition motion-reduce:transition-none cursor-pointer text-sm text-stone-800 dark:text-stone-100"
            >
              {menus.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </Card>

      {(menuPending || pageState === "loading") && items.length === 0 && (
        <Card>
          <p className="text-sm text-stone-500 dark:text-stone-400">
            در حال دریافت نظرها...
          </p>
        </Card>
      )}

      {pageState === "error" && (
        <Card>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-sm text-red-600 dark:text-red-400">دریافت نظرها انجام نشد.</p>
            <button
              type="button"
              onClick={retry}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs border border-stone-200 dark:border-white/10 text-stone-700 dark:text-stone-200 hover:border-ember-500 transition motion-reduce:transition-none cursor-pointer"
            >
              <RefreshCw size={14} />
              تلاش دوباره
            </button>
          </div>
        </Card>
      )}

      {pageState === "ready" && menus.length === 0 && !menuPending && (
        <Card>
          <p className="text-center py-6 text-stone-500 dark:text-stone-400 text-sm">
            هنوز منویی نساخته‌اید.
          </p>
        </Card>
      )}

      {pageState === "ready" && menus.length > 0 && items.length === 0 && (
        <Card>
          <p className="text-center py-6 text-stone-500 dark:text-stone-400 text-sm">
            این منو آیتمی ندارد.
          </p>
        </Card>
      )}

      {items.map((item) => {
        const agg = aggregates[item.id];
        const entries = agg?.items ?? [];
        const hiddenCount = entries.filter((e) => e.visible === false).length;
        return (
          <Card key={item.id}>
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold text-stone-900 dark:text-stone-100 truncate">
                  {item.name}
                </h2>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                  {item.categoryName}
                </p>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <Star size={16} className="text-amber-400 dark:text-amber-300" fill="currentColor" />
                {agg ? (
                  <span className="text-stone-700 dark:text-stone-200">
                    میانگین {formatNumber(Math.round(agg.average * 10) / 10)} از{" "}
                    {formatNumber(agg.count)} نظر
                    {hiddenCount > 0 && (
                      <span className="text-stone-500 dark:text-stone-400">
                        {" "}
                        ({formatNumber(hiddenCount)} مخفی)
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="text-xs text-stone-500 dark:text-stone-400">
                    در حال دریافت...
                  </span>
                )}
              </div>
            </div>

            {agg && entries.length === 0 && (
              <p className="mt-4 text-center py-4 text-stone-500 dark:text-stone-400 text-sm">
                هنوز نظری برای این آیتم ثبت نشده است.
              </p>
            )}

            {entries.length > 0 && (
              <ul className="mt-4 space-y-3">
                {entries.map((entry, idx) => {
                  const visible = entry.visible ?? true;
                  const key = entry.id ?? `${item.id}-${idx}`;
                  const busy = togglingId === entry.id;
                  return (
                    <li
                      key={key}
                      className={cn(
                        "rounded-xl border p-3 transition motion-reduce:transition-none",
                        visible
                          ? "border-stone-200 dark:border-white/10 bg-white dark:bg-night-800"
                          : "border-dashed border-stone-300 dark:border-white/10 bg-stone-50 dark:bg-white/5 opacity-80"
                      )}
                    >
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <Stars value={entry.stars} />
                        <Badge tone={visible ? "success" : "neutral"}>
                          {visible ? "نمایش" : "مخفی"}
                        </Badge>
                      </div>
                      {entry.comment && (
                        <p className="mt-2 text-sm text-stone-700 dark:text-stone-200 break-words">
                          {entry.comment}
                        </p>
                      )}
                      <div className="mt-2 flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-xs text-stone-500 dark:text-stone-400">
                          {formatFaDateTime(
                            typeof entry.createdAt === "string"
                              ? entry.createdAt
                              : undefined,
                            { monthName: true }
                          )}
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={!entry.id || busy}
                          onClick={() => toggle(item.id, entry)}
                          className="gap-1"
                        >
                          {visible ? <EyeOff size={14} /> : <Eye size={14} />}
                          {busy
                            ? "لطفا صبر کنید..."
                            : visible
                              ? "مخفی کردن"
                              : "نمایش"}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        );
      })}
    </div>
  );
}
