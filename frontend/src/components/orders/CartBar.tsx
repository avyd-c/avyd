"use client";

import { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Minus,
  Plus,
  ShoppingCart,
  Trash2,
} from "lucide-react";
import { cn } from "@/libs/utils";
import { formatNumberFor, formatPriceFor } from "@/libs/price";
import { usePublicStrings } from "@/features/i18n/public-strings-context";
import { formatString } from "@/features/i18n/public-strings";
import type { CartLine, CartSelection } from "@/features/order/cart";
import { lineKey } from "@/features/order/cart";
import type { ItemOptionGroupType } from "@/store/menu/menuSlice";

export interface CartApi {
  qtyOf?: (menuItemId: string) => number;
  add: (line: Omit<CartLine, "qty">, qty?: number) => void;
  setQty: (
    menuItemId: string,
    qty: number,
    selections?: CartSelection[] | null
  ) => void;
  remove: (menuItemId: string, selections?: CartSelection[] | null) => void;
  /**
   * Option groups for an item, wired by `PublicMenuClient` from the painted
   * menu. This is how `QuantityStepper` learns the groups without the three
   * themes threading a new prop through — they keep passing `cart` opaquely.
   */
  getOptionGroups?: (menuItemId: string) => ItemOptionGroupType[];
}

/**
 * Accent of the stepper, so it belongs to the menu theme it sits in rather than
 * always being the brand ember. `classic` and `midnight` both read correctly on
 * ember; `garden` passes `"green"`.
 */
export type StepperTone = "orange" | "green";

const TONE_SOLID: Record<StepperTone, string> = {
  orange: "bg-ember-500 hover:bg-ember-600 text-white",
  green: "bg-emerald-600 hover:bg-emerald-700 text-white",
};

const TONE_HOVER: Record<StepperTone, string> = {
  orange: "hover:bg-ember-600",
  green: "hover:bg-emerald-700",
};

/**
 * Compact quantity stepper used inside menu themes.
 *
 * Mounted inside a menu theme, so it reads the same
 * `PublicStringsProvider` the themes do — the "add" label and the quantity
 * button `aria-label`s follow the menu's language, and the prices beside them are
 * formatted with it.
 *
 * Items WITH option groups render a single-select picker per group instead of
 * the plain stepper: each group shows its options with their price deltas,
 * required groups are badged, and the add button stays blocked until every
 * required group has exactly one pick (a translated notice names the missing
 * group). The button label carries the estimated total
 * (`base + ΣpriceDelta`) — an estimate only, the server reprices at submit.
 */
export function QuantityStepper({
  cart,
  menuItemId,
  name,
  price,
  available,
  tone = "orange",
  optionGroups,
  qty: qtyProp,
}: {
  cart: CartApi | null;
  menuItemId: string;
  name: string;
  price: number;
  available: boolean;
  tone?: StepperTone;
  /**
   * Override for the groups. The themes never pass it — they hand `cart`
   * through opaquely, so `cart.getOptionGroups` (wired by `PublicMenuClient`)
   * is the usual source.
   */
  optionGroups?: ItemOptionGroupType[];
  qty?: number;
}) {
  const { lang, strings: s } = usePublicStrings();
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  if (!cart || !available) return null;
  const groups = optionGroups ?? cart.getOptionGroups?.(menuItemId) ?? [];
  if (groups.length === 0) {
    return (
      <PlainQuantityStepper
        cart={cart}
        menuItemId={menuItemId}
        name={name}
        price={price}
        tone={tone}
        qty={qtyProp}
      />
    );
  }

  const pick = (groupName: string, optionName: string) => {
    setPicked((prev) => ({ ...prev, [groupName]: optionName }));
    setNotice(null);
  };

  // Display estimate only — the server recomputes the authoritative total.
  const estimate =
    price +
    groups.reduce(
      (sum, group) =>
        sum +
        (group.options.find((o) => o.name === picked[group.name])
          ?.priceDelta ?? 0),
      0
    );

  const handleAdd = () => {
    const missing = groups.find(
      (group) =>
        group.required &&
        !group.options.some((o) => o.name === picked[group.name])
    );
    if (missing) {
      setNotice(
        formatString(s.cart_option_required_notice, { group: missing.name })
      );
      return;
    }
    setNotice(null);
    cart.add(
      {
        menuItemId,
        name,
        unitPrice: estimate,
        selections: groups
          .filter((group) => picked[group.name] !== undefined)
          .map((group) => ({
            groupName: group.name,
            optionName: picked[group.name],
          })),
      },
      1
    );
  };

  return (
    <div className="mt-1 space-y-2">
      {groups.map((group) => (
        <fieldset key={group.name} className="space-y-1.5">
          <legend className="flex items-center gap-1.5 text-xs font-semibold text-inherit">
            <span className="truncate">{group.name}</span>
            {group.required ? (
              <span className="shrink-0 rounded-full border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-500 dark:text-red-400">
                {s.menu_option_required_badge}
              </span>
            ) : (
              <span className="shrink-0 text-[11px] font-normal opacity-70">
                {s.common_optional}
              </span>
            )}
          </legend>
          <div className="flex flex-wrap gap-1.5">
            {group.options.map((option) => {
              const active = picked[group.name] === option.name;
              return (
                <button
                  key={option.name}
                  type="button"
                  aria-pressed={active}
                  onClick={() => pick(group.name, option.name)}
                  className={cn(
                    "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold transition motion-reduce:transition-none",
                    active
                      ? "border-ember-500 bg-ember-500 font-semibold text-white hover:bg-ember-600"
                      : "border-stone-300 text-inherit hover:border-ember-500 hover:text-ember-700 dark:border-white/10 dark:hover:border-amber-400 dark:hover:text-amber-400"
                  )}
                >
                  <span className="max-w-32 truncate">{option.name}</span>
                  <span
                    className={cn(
                      "whitespace-nowrap font-semibold",
                      !active && "opacity-80"
                    )}
                  >
                    +{formatPriceFor(lang, option.priceDelta)}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
      {notice && (
        <p role="alert" className="text-xs text-red-500 dark:text-red-400">
          {notice}
        </p>
      )}
      <button
        type="button"
        onClick={handleAdd}
        className={cn(
          "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full px-4 py-1.5 text-xs font-semibold transition motion-reduce:transition-none",
          TONE_SOLID[tone]
        )}
      >
        <Plus size={14} />
        {formatString(s.cart_add_with_price, {
          label: s.cart_add,
          price: formatPriceFor(lang, estimate),
        })}
      </button>
    </div>
  );
}

/**
 * The original add/stepper for items without option groups, unchanged.
 *
 * Split out so `QuantityStepper` can branch on `groups.length` after its
 * hooks: the option picker needs `useState` for the picks, and hooks must
 * not sit after a conditional return.
 */
function PlainQuantityStepper({
  cart,
  menuItemId,
  name,
  price,
  tone,
  qty: qtyProp,
}: {
  cart: CartApi;
  menuItemId: string;
  name: string;
  price: number;
  tone: StepperTone;
  qty?: number;
}) {
  const { lang, strings: s } = usePublicStrings();

  const qty = qtyProp ?? cart.qtyOf?.(menuItemId) ?? 0;
  if (qty === 0) {
    return (
      <button
        type="button"
        onClick={() => cart.add({ menuItemId, name, unitPrice: price }, 1)}
        className={cn(
          "shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold transition motion-reduce:transition-none cursor-pointer",
          TONE_SOLID[tone]
        )}
      >
        <Plus size={14} />
        {s.cart_add}
      </button>
    );
  }
  return (
    <div
      className={cn(
        "shrink-0 inline-flex items-center gap-1 rounded-full text-xs",
        TONE_SOLID[tone]
      )}
    >
      <button
        type="button"
        aria-label={s.cart_increase_qty}
        onClick={() => cart.setQty(menuItemId, qty + 1)}
        className={cn(
          "w-9 h-9 grid place-items-center rounded-full transition motion-reduce:transition-none cursor-pointer shrink-0",
          TONE_HOVER[tone]
        )}
      >
        <Plus size={12} />
      </button>
      <span className="min-w-5 text-center font-bold">
        {formatNumberFor(lang, qty)}
      </span>
      <button
        type="button"
        aria-label={s.cart_decrease_qty}
        onClick={() => cart.setQty(menuItemId, qty - 1)}
        className={cn(
          "w-9 h-9 grid place-items-center rounded-full transition motion-reduce:transition-none cursor-pointer shrink-0",
          TONE_HOVER[tone]
        )}
      >
        {qty === 1 ? <Trash2 size={12} /> : <Minus size={12} />}
      </button>
    </div>
  );
}

/** How long the "removed" confirmation and the armed clear button stay up. */
const NOTICE_MS = 2400;

export interface CartBarProps {
  lines: CartLine[];
  count: number;
  subtotal: number;
  setQty: (
    menuItemId: string,
    qty: number,
    selections?: CartSelection[] | null
  ) => void;
  remove: (menuItemId: string, selections?: CartSelection[] | null) => void;
  clear: () => void;
  checkoutHref: string;
  variant?: "light" | "dark";
}

/**
 * Floating cart summary pinned above the language switcher.
 *
 * Collapsed by default so it stays a single summary row on a phone: the line
 * list is the only thing that grows, and it only grows when the customer asks
 * for it. Removing a line is announced in a permanently reserved strip instead
 * of the row simply vanishing, and emptying the whole cart takes two taps —
 * it is the one irreversible thing in here.
 *
 * Every string and every price follows the menu's language through
 * `PublicStringsProvider`; the reserved strip, the two-tap clear and every class
 * are unchanged.
 */
export function CartBar({
  lines,
  count,
  subtotal,
  setQty,
  remove,
  clear,
  checkoutHref,
  variant = "light",
}: CartBarProps) {
  const { lang, strings: s } = usePublicStrings();
  const [expanded, setExpanded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [clearArmed, setClearArmed] = useState(false);

  // Both messages are transient: the notice after a removal, and the armed
  // state of the clear button, which falls back to disarmed on its own so a
  // forgotten armed button can never be the click that empties the cart.
  useEffect(() => {
    if (!notice && !clearArmed) return;
    const timer = setTimeout(() => {
      setNotice(null);
      setClearArmed(false);
    }, NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice, clearArmed]);

  if (count === 0) return null;
  const dark = variant === "dark";

  const handleRemove = (line: CartLine) => {
    remove(line.menuItemId, line.selections);
    setNotice(formatString(s.cart_removed, { name: line.name }));
  };

  const selectionText = (line: CartLine) =>
    (line.selections ?? [])
      .map((sel) =>
        formatString(s.cart_selection_line, {
          group: sel.groupName,
          option: sel.optionName,
        })
      )
      .join(" · ");

  return (
    <div
      className={cn(
        "pointer-events-auto w-full max-w-3xl rounded-2xl border shadow-xl",
        dark
          ? "bg-night-800 border-white/10 text-stone-100"
          : "bg-white border-stone-200 text-stone-800"
      )}
    >
      <div className="flex items-center justify-between gap-3 flex-wrap px-4 py-3">
        <span className="flex items-center gap-2 text-sm font-semibold min-w-0">
          <ShoppingCart
            size={18}
            className={cn("shrink-0", dark ? "text-amber-400" : "text-ember-700")}
          />
          {formatString(s.cart_items_count, {
            count: formatNumberFor(lang, count),
          })}
          <span
            className={cn(
              "font-bold whitespace-nowrap",
              dark ? "text-stone-100" : "text-stone-900"
            )}
          >
            {formatPriceFor(lang, subtotal)}
          </span>
        </span>
        <span className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (clearArmed) {
                setClearArmed(false);
                // No confirmation message here: emptying the cart unmounts this
                // bar, so the bar disappearing *is* the feedback.
                clear();
              } else {
                setClearArmed(true);
              }
            }}
            className={cn(
              "px-3 py-1.5 rounded-lg text-xs transition motion-reduce:transition-none cursor-pointer",
              clearArmed
                ? "bg-red-500 text-white hover:bg-red-600"
                : dark
                  ? "bg-white/10 text-stone-100 hover:bg-white/15"
                  : "bg-stone-100 text-stone-700 hover:bg-stone-200"
            )}
          >
            {clearArmed ? s.cart_clear_confirm : s.cart_clear}
          </button>
          <a
            href={checkoutHref}
            className="px-4 py-1.5 rounded-xl bg-ember-500 text-white text-xs font-semibold hover:bg-ember-600 transition motion-reduce:transition-none cursor-pointer focus:outline-none focus:ring-2 focus:ring-ember-500/50"
          >
            {s.cart_checkout}
          </a>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-controls="cart-bar-lines"
            aria-label={expanded ? s.cart_close_lines : s.cart_open_lines}
            title={expanded ? s.cart_close_lines : s.cart_open_lines}
            className={cn(
              "w-9 h-9 grid place-items-center rounded-lg transition motion-reduce:transition-none cursor-pointer shrink-0",
              dark
                ? "bg-white/10 text-stone-100 hover:bg-white/15"
                : "bg-stone-100 text-stone-700 hover:bg-stone-200"
            )}
          >
            {expanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
        </span>
      </div>

      {/* Reserved height: the strip is always `h-6`, so a removal confirmation
          never pushes the lines below it around. */}
      <p
        role="status"
        aria-live="polite"
        className={cn(
          "flex items-center gap-1 px-4 h-6 text-xs",
          dark ? "text-stone-400" : "text-stone-500"
        )}
      >
        {notice && (
          <>
            <Check size={12} className="shrink-0" />
            <span className="flex-1 min-w-0 truncate">{notice}</span>
          </>
        )}
      </p>

      {expanded && (
        <ul
          id="cart-bar-lines"
          className={cn(
            "max-h-40 overflow-y-auto divide-y px-4 pb-2",
            dark ? "divide-white/5 text-stone-100" : "divide-stone-100 text-stone-800"
          )}
        >
          {lines.map((line) => (
            <li
              key={lineKey(line.menuItemId, line.selections)}
              className="flex items-center justify-between gap-2 flex-wrap py-2 text-xs"
            >
              <span className="flex-1 min-w-0">
                <span className="block truncate">{line.name}</span>
                {(line.selections ?? []).length > 0 && (
                  <span
                    className={cn(
                      "block truncate",
                      dark ? "text-stone-400" : "text-stone-500"
                    )}
                  >
                    {selectionText(line)}
                  </span>
                )}
              </span>
              <span
                className={cn(
                  "font-semibold whitespace-nowrap",
                  dark ? "text-stone-100" : "text-stone-900"
                )}
              >
                {formatPriceFor(lang, line.qty * line.unitPrice)}
              </span>
              <span className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  aria-label={s.cart_increase_qty}
                  onClick={() =>
                    setQty(line.menuItemId, line.qty + 1, line.selections)
                  }
                  className={cn(
                    "w-9 h-9 grid place-items-center rounded-lg transition motion-reduce:transition-none cursor-pointer shrink-0",
                    dark
                      ? "bg-white/10 text-stone-100 hover:bg-white/15"
                      : "bg-stone-100 text-stone-700 hover:bg-stone-200"
                  )}
                >
                  <Plus size={12} />
                </button>
                <span className="min-w-5 text-center font-bold">
                  {formatNumberFor(lang, line.qty)}
                </span>
                <button
                  type="button"
                  aria-label={s.cart_decrease_qty}
                  onClick={() =>
                    setQty(line.menuItemId, line.qty - 1, line.selections)
                  }
                  className={cn(
                    "w-9 h-9 grid place-items-center rounded-lg transition motion-reduce:transition-none cursor-pointer shrink-0",
                    dark
                      ? "bg-white/10 text-stone-100 hover:bg-white/15"
                      : "bg-stone-100 text-stone-700 hover:bg-stone-200"
                  )}
                >
                  <Minus size={12} />
                </button>
                <button
                  type="button"
                  aria-label={s.cart_remove_item}
                  onClick={() => handleRemove(line)}
                  className={cn(
                    "w-9 h-9 grid place-items-center rounded-lg transition motion-reduce:transition-none cursor-pointer shrink-0",
                    dark
                      ? "text-red-400 hover:bg-red-500/10"
                      : "text-red-500 hover:bg-red-500/10"
                  )}
                >
                  <Trash2 size={12} />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}