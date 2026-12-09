"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RotateCcw, Sparkles } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchRecommendations } from "@/store/recommendations/action";
import {
  appendHistoryIds,
  readHistory,
} from "@/features/recommendations/history";
import type {
  RecommendationReason,
  RecommendationsResponse,
} from "@/features/recommendations/schemas";
import type { menuItemType, menuType } from "@/store/menu/menuSlice";
import { usePublicStrings } from "@/features/i18n/public-strings-context";
import { formatPriceFor } from "@/libs/price";
import { getUploadUrl, getUploadVariantUrl } from "@/libs/menu-image";

/**
 * Delay before the strip asks for picks. The timer both keeps the first paint
 * free of an extra request and produces the `dwellSeconds` signal: elapsed
 * seconds since mount, measured when the request fires.
 */
const DWELL_MS = 5000;

type Status = "waiting" | "loading" | "ready" | "error";

/**
 * Context-aware recommendation strip for the public menu (issue #182).
 *
 * Fires exactly one `GET /recommendations/` per mount after the dwell timer
 * (plus manual retries), sending the device hour, its stored history and the
 * measured dwell. Renders nothing until the answer arrives, nothing when the
 * answer holds no renderable pick, and a quiet retry row on failure — never a
 * toast, so a failing engine cannot spam the visitor. Shown picks are recorded
 * back into the device history (`history_repeat` seed for the next visit).
 *
 * Every string comes from `usePublicStrings()`, prices through
 * `formatPriceFor`, `dir` from the same hook: nothing here hardcodes a
 * language or a direction.
 */
export default function RecommendationStrip({ menu }: { menu: menuType }) {
  const dispatch = useAppDispatch();
  const { lang, dir, strings: s } = usePublicStrings();
  const { items } = useAppSelector((state) => state.recommendations);
  const [status, setStatus] = useState<Status>("waiting");
  const firedRef = useRef(false);
  const mountedAtRef = useRef<number | null>(null);

  const reasonCopy: Record<RecommendationReason, string> = useMemo(
    () => ({
      morning_combo: s.reco_reason_morning_combo,
      evening_drink: s.reco_reason_evening_drink,
      history_repeat: s.reco_reason_history_repeat,
    }),
    [s]
  );

  const elapsedSinceMount = useCallback(
    () =>
      Math.max(
        0,
        Math.round((Date.now() - (mountedAtRef.current ?? Date.now())) / 1000)
      ),
    []
  );

  const load = useCallback(
    (dwellSeconds: number) => {
      setStatus("loading");
      dispatch(
        fetchRecommendations({
          hour: new Date().getHours(),
          history: readHistory(),
          dwellSeconds,
          menuId: menu.id,
        })
      )
        .unwrap()
        .then((res) => {
          const picked =
            (res as { data?: RecommendationsResponse })?.data?.items ?? [];
          appendHistoryIds(picked.map((item) => item.itemId));
          setStatus("ready");
        })
        .catch(() => {
          setStatus("error");
        });
    },
    [dispatch, menu.id]
  );

  useEffect(() => {
    if (firedRef.current) return;
    firedRef.current = true;
    mountedAtRef.current = Date.now();
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) load(elapsedSinceMount());
    }, DWELL_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [load, elapsedSinceMount]);

  const byId = useMemo(() => {
    const map = new Map<string, menuItemType>();
    for (const category of menu.categories ?? []) {
      for (const item of category.items ?? []) {
        map.set(item.id, item);
      }
    }
    return map;
  }, [menu]);

  // Null until ready: the painted menu must render alone first, and a strip
  // with no renderable pick is a strip, not an empty box.
  if (status === "waiting" || status === "loading") return null;

  // A failing engine degrades to one retry row, never to a toast: toasts
  // would fire per mount and there is no visitor action to confirm.
  if (status === "error") {
    return (
      <section
        dir={dir}
        aria-label={s.reco_title}
        className="mx-4 mt-4 flex items-center justify-between gap-2 flex-wrap rounded-2xl border border-stone-300/40 dark:border-white/10 bg-sand-50/60 dark:bg-ink-800/50 backdrop-blur-lg px-4 py-3 shadow-lg"
      >
        <p className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-200">
          <Sparkles size={16} className="text-ember-500" />
          {s.reco_title}
        </p>
        <button
          type="button"
          onClick={() => load(elapsedSinceMount())}
          className="inline-flex items-center gap-1.5 min-w-9 min-h-9 px-3 py-1.5 rounded-xl text-xs font-medium border border-gray-300 dark:border-neutral-600 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-neutral-800 transition cursor-pointer"
        >
          <RotateCcw size={14} />
          {s.common_retry}
        </button>
      </section>
    );
  }

  const visible = items
    .map((pick) => ({ pick, item: byId.get(pick.itemId) }))
    .filter(
      (entry): entry is { pick: (typeof items)[number]; item: menuItemType } =>
        !!entry.item && entry.item.available
    );
  if (visible.length === 0) return null;

  return (
    <section
      dir={dir}
      aria-label={s.reco_title}
      className="mx-4 mt-4 rounded-2xl border border-stone-300/40 dark:border-white/10 bg-sand-50/60 dark:bg-ink-800/50 backdrop-blur-lg shadow-lg p-4 md:p-6"
    >
      <h2 className="flex items-center gap-2 text-base font-bold text-gray-900 dark:text-white">
        <Sparkles size={18} className="text-ember-500" />
        {s.reco_title}
      </h2>
      <ul className="mt-3 flex gap-3 overflow-x-auto pb-1 snap-x">
        {visible.map(({ pick, item }) => {
          const imageUrl = getUploadVariantUrl(item.image, "thumb");
          const originalUrl = getUploadUrl(item.image);
          return (
            <li
              key={pick.itemId}
              className="snap-start shrink-0 w-40 rounded-xl border border-gray-200 dark:border-neutral-700 bg-white/70 dark:bg-neutral-800/50 overflow-hidden"
            >
              {imageUrl ? (
                <img
                  src={imageUrl}
                  alt=""
                  width={160}
                  height={96}
                  loading="lazy"
                  className="h-24 w-full object-cover"
                  onError={(e) => {
                    const img = e.currentTarget;
                    // One fallback only: an old upload has no thumb sibling,
                    // and a broken original must not loop on itself.
                    if (img.dataset.fallback) return;
                    img.dataset.fallback = "1";
                    if (originalUrl) img.src = originalUrl;
                  }}
                />
              ) : null}
              <div className="p-2.5 space-y-1">
                <p className="truncate text-sm font-semibold text-gray-900 dark:text-white">
                  {item.name}
                </p>
                <p className="text-xs font-bold text-ember-700 dark:text-ember-500">
                  {formatPriceFor(lang, item.price)}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {reasonCopy[pick.reason]}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
