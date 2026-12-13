"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Plus, RotateCcw, Sparkles, X } from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchRecommendations } from "@/store/recommendations/action";
import {
  appendHistoryIds,
  readHistory,
} from "@/features/recommendations/history";
import {
  directCartLine,
  resolveRecommendationCartAction,
  resolveRecommendationEntries,
} from "@/features/recommendations/cart-action";
import type {
  RecommendationReason,
  RecommendationsResponse,
} from "@/features/recommendations/schemas";
import type { menuItemType, menuType } from "@/store/menu/menuSlice";
import { usePublicStrings } from "@/features/i18n/public-strings-context";
import { formatString } from "@/features/i18n/public-strings";
import { formatPriceFor } from "@/libs/price";
import { getUploadUrl, getUploadVariantUrl } from "@/libs/menu-image";
import { cn } from "@/libs/utils";
import { QuantityStepper, type CartApi } from "@/components/orders/CartBar";

/**
 * Delay before the strip asks for picks. The timer both keeps the first paint
 * free of an extra request and produces the `dwellSeconds` signal: elapsed
 * seconds since mount, measured when the request fires.
 */
const DWELL_MS = 5000;

/** How long the inline «added» confirmation stays under the strip. */
const ADDED_MS = 2400;

type Status = "waiting" | "loading" | "ready" | "error";

/**
 * Context-aware recommendation strip for the public menu (issue #182), with
 * the add-to-cart action from issue #221.
 *
 * Fires exactly one `GET /recommendations/` per mount after the dwell timer
 * (plus manual retries), sending the device hour, its stored history and the
 * measured dwell. Renders nothing until the answer arrives, nothing when the
 * answer holds no renderable pick, and a quiet retry row on failure — never a
 * toast, so a failing engine cannot spam the visitor. Shown picks are recorded
 * back into the device history (`history_repeat` seed for the next visit).
 *
 * Each pick now carries the same cart affordance as the menu item list:
 * a plain item is added directly, an item with option groups opens the
 * existing option picker (`QuantityStepper`) in a panel under the strip, and
 * an unavailable item shows a translated disabled reason instead of a
 * control. Every add goes through the one `CartApi` the themes use, so the
 * cart bar below updates exactly as if the item was added from the menu.
 *
 * Every string comes from `usePublicStrings()`, prices through
 * `formatPriceFor`, `dir` from the same hook: nothing here hardcodes a
 * language or a direction.
 */
export default function RecommendationStrip({
  menu,
  cart,
}: {
  menu: menuType;
  cart: CartApi | null;
}) {
  const dispatch = useAppDispatch();
  const { lang, dir, strings: s } = usePublicStrings();
  const { items } = useAppSelector((state) => state.recommendations);
  const [status, setStatus] = useState<Status>("waiting");
  const [added, setAdded] = useState<string | null>(null);
  const [pickingId, setPickingId] = useState<string | null>(null);
  const firedRef = useRef(false);
  const mountedAtRef = useRef<number | null>(null);

  /*
   * The cart the strip renders, with the one thing it adds: every add is
   * announced inline and closes the option panel. It still delegates to the
   * single `CartApi` the menu themes use — there is no second cart.
   */
  const cartWithFeedback: CartApi | null = cart
    ? {
        ...cart,
        add: (line, qty) => {
          cart.add(line, qty);
          setAdded(formatString(s.reco_added_notice, { name: line.name }));
          setPickingId(null);
        },
      }
    : null;

  // The confirmation is transient and announced through a reserved
  // `role="status"` row, so it never shifts the strip when it appears.
  useEffect(() => {
    if (!added) return;
    const timer = window.setTimeout(() => setAdded(null), ADDED_MS);
    return () => window.clearTimeout(timer);
  }, [added]);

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

  // An unavailable pick keeps its card (with a translated reason) instead of
  // disappearing; only a pick the menu no longer contains is dropped, because
  // there is nothing to render for it.
  const visible = resolveRecommendationEntries(items, byId);
  if (visible.length === 0) return null;

  const picking =
    pickingId === null
      ? null
      : (visible.find((entry) => entry.item.id === pickingId) ?? null);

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
          const action = resolveRecommendationCartAction(
            item,
            cartWithFeedback !== null
          );
          const isPicking = picking?.item.id === item.id;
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
                  className={cn(
                    "h-24 w-full object-cover",
                    !item.available && "opacity-60 grayscale"
                  )}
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

                {action.kind === "add" && cartWithFeedback ? (
                  <button
                    type="button"
                    onClick={() =>
                      cartWithFeedback.add(directCartLine(item), 1)
                    }
                    aria-label={formatString(s.reco_add_aria, {
                      name: item.name,
                    })}
                    className="mt-1 inline-flex w-full min-h-9 items-center justify-center gap-1 rounded-full bg-ember-500 hover:bg-ember-600 px-2 py-1.5 text-xs font-semibold text-white transition motion-reduce:transition-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-ember-500/50"
                  >
                    <Plus size={14} />
                    {s.cart_add}
                  </button>
                ) : null}

                {action.kind === "options" && cartWithFeedback ? (
                  <button
                    type="button"
                    onClick={() => setPickingId(isPicking ? null : item.id)}
                    aria-expanded={isPicking}
                    aria-controls="reco-option-panel"
                    aria-label={formatString(s.reco_choose_options_aria, {
                      name: item.name,
                    })}
                    className="mt-1 inline-flex w-full min-h-9 items-center justify-center gap-1 rounded-full border border-gray-300 dark:border-neutral-600 px-2 py-1.5 text-xs font-semibold text-gray-700 dark:text-gray-200 hover:border-ember-500 hover:text-ember-700 dark:hover:border-amber-400 dark:hover:text-amber-400 transition motion-reduce:transition-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-ember-500/50"
                  >
                    {s.reco_choose_options}
                  </button>
                ) : null}

                {action.kind === "disabled" && action.reason === "unavailable" ? (
                  <p className="mt-1 rounded-full border border-red-200 bg-red-50 px-2 py-1 text-center text-[11px] font-medium text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                    {s.menu_unavailable}
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      {/*
        The option picker is the existing `QuantityStepper`, not a second
        implementation: it owns the group pickers, the required-group guard and
        the add button. It lives under the strip because a 160px card cannot
        hold a legible picker.
      */}
      {picking && cartWithFeedback ? (
        <div
          id="reco-option-panel"
          className="mt-3 overflow-x-auto rounded-xl border border-gray-200 dark:border-neutral-700 bg-white/70 dark:bg-neutral-800/50 p-3 text-gray-900 dark:text-gray-100"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="min-w-0 truncate text-sm font-semibold text-gray-900 dark:text-white">
              {picking.item.name}
            </p>
            <button
              type="button"
              onClick={() => setPickingId(null)}
              aria-label={s.common_cancel}
              title={s.common_cancel}
              className="shrink-0 min-w-9 min-h-9 grid place-items-center rounded-lg text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-neutral-700 hover:text-gray-900 dark:hover:text-white transition motion-reduce:transition-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-ember-500/50"
            >
              <X size={16} />
            </button>
          </div>
          <QuantityStepper
            key={picking.item.id}
            cart={cartWithFeedback}
            menuItemId={picking.item.id}
            name={picking.item.name}
            price={picking.item.price}
            available
            optionGroups={picking.item.optionGroups ?? []}
          />
        </div>
      ) : null}

      {/* Reserved height: the confirmation never pushes the strip around. */}
      <p
        role="status"
        aria-live="polite"
        className="mt-2 flex items-center gap-1 h-5 text-xs text-green-700 dark:text-green-400"
      >
        {added && (
          <>
            <Check size={12} className="shrink-0" />
            <span className="min-w-0 truncate">{added}</span>
          </>
        )}
      </p>
    </section>
  );
}
