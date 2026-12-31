"use client";

import { useCallback, useMemo, useState } from "react";
import type { CSSProperties, MouseEvent as ReactMouseEvent } from "react";
import Link from "next/link";
import type { ItemOptionGroupType } from "@/store/menu/menuSlice";
import { resolveMenuAppearance } from "@/features/menu/appearance";
import { menuThemeChrome } from "@/features/menu/theme-chrome";
import PublicMenuRenderer from "@/components/menus/themes/PublicMenuRenderer";
import { CartBar, type CartApi } from "@/components/orders/CartBar";
import { useCart, buildQtyByItem } from "@/features/order/cart";
import { DEMO_MENU } from "./demo-menu";

/**
 * The sample menu as the diner sees it: the same theme renderer, quantity
 * stepper (including the option picker) and cart bar as `/menu/[slug]`,
 * driven by the fixed fixture in `demo-menu.ts` instead of the backend.
 * The cart is the real local cart under the demo slug, so adding, options
 * and quantities behave exactly like a live menu.
 *
 * Two things a live menu has are deliberately absent here: the background
 * refetch/recommendations/ratings calls (there is no menu id on the
 * server to ask about) and a real checkout — the cart bar's checkout is a
 * `#` anchor intercepted below, which explains the sample instead of
 * posting an order nobody owns.
 */
export default function DemoMenuClient() {
  const cart = useCart(DEMO_MENU.slug);
  const [checkoutNotice, setCheckoutNotice] = useState(false);

  // One resolved appearance for the renderer and the cart bar, read the same
  // way `PublicMenuClient` reads a live menu's.
  const appearance = resolveMenuAppearance(DEMO_MENU);
  const chrome = menuThemeChrome(appearance.theme);
  const accentStyle = {
    "--menu-accent": appearance.accentHex,
    "--menu-accent-on": appearance.accentOnHex,
    "--menu-accent-text": appearance.accentTextHex,
  } as CSSProperties;

  // Option groups for the stepper, looked up against the fixture — the same
  // seam `PublicMenuClient` wires against the painted menu.
  const itemById = useMemo(() => {
    const map = new Map<string, ItemOptionGroupType[]>();
    for (const category of DEMO_MENU.categories ?? []) {
      for (const item of category.items ?? []) {
        map.set(item.id, item.optionGroups ?? []);
      }
    }
    return map;
  }, []);
  const getOptionGroups = useCallback(
    (menuItemId: string) => itemById.get(menuItemId) ?? [],
    [itemById]
  );
  const quantities = useMemo(
    () => (cart.lines ? buildQtyByItem(cart.lines) : new Map<string, number>()),
    [cart.lines]
  );
  const themeCart: CartApi = useMemo(
    () => ({
      add: cart.add,
      setQty: cart.setQty,
      remove: cart.remove,
      getOptionGroups,
    }),
    [cart.add, cart.setQty, cart.remove, getOptionGroups]
  );

  // The sample's checkout anchor points at `#`; intercept it in the dock so
  // the tap explains itself (and offers the real signup) instead of
  // navigating anywhere. The signup link in the notice is a real href and
  // is left alone.
  const handleDockClickCapture = (e: ReactMouseEvent<HTMLDivElement>) => {
    const anchor = (e.target as HTMLElement).closest("a");
    if (anchor?.getAttribute("href")?.startsWith("#")) {
      e.preventDefault();
      setCheckoutNotice(true);
    }
  };

  return (
    <div
      data-menu-theme={appearance.theme}
      data-menu-accent={appearance.accent}
      data-menu-card-style={appearance.cardStyle}
      className={`public-menu-root pb-32 ${chrome.className}`}
      style={{ colorScheme: chrome.colorScheme, ...accentStyle }}
    >
      <PublicMenuRenderer menu={DEMO_MENU} cart={themeCart} quantities={quantities} />

      <div
        className="fixed bottom-4 inset-x-0 z-40 flex flex-col items-center gap-2 pointer-events-none px-4"
        onClickCapture={handleDockClickCapture}
      >
        {checkoutNotice && (
          <p
            role="status"
            className="pointer-events-auto max-w-3xl w-full rounded-2xl border border-ember-500/30 bg-white dark:bg-night-800 px-4 py-2.5 text-sm text-stone-700 dark:text-stone-200 shadow-lg text-center"
          >
            این یک منوی نمونه است و سفارشی ثبت نمی‌شود.{" "}
            <Link
              href="/login"
              className="font-semibold text-ember-700 dark:text-ember-200 underline underline-offset-4 hover:opacity-80 transition-opacity motion-reduce:transition-none"
            >
              منوی واقعی‌تان را رایگان بسازید
            </Link>
          </p>
        )}
        <CartBar
          lines={cart.lines}
          count={cart.count}
          subtotal={cart.subtotal}
          setQty={cart.setQty}
          remove={cart.remove}
          clear={cart.clear}
          variant={appearance.tone === "dark" ? "dark" : "light"}
          checkoutHref="#demo-checkout"
        />
      </div>
    </div>
  );
}
