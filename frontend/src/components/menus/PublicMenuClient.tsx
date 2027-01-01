"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BookOpen, History, MessageSquareWarning, WifiOff } from "lucide-react";
import type { ItemOptionGroupType, menuType } from "@/store/menu/menuSlice";
import { getPublicMenu } from "@/store/menu/action";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { resolveMenuAppearance } from "@/features/menu/appearance";
import { menuThemeChrome } from "@/features/menu/theme-chrome";
import {
  languageLabel,
  DEFAULT_MENU_LANGUAGE,
} from "@/features/menu/languages";
import { usePublicStrings } from "@/features/i18n/public-strings-context";
import PublicMenuRenderer from "@/components/menus/themes/PublicMenuRenderer";
import RecommendationStrip from "@/components/menus/RecommendationStrip";
import { CartBar, type CartApi } from "@/components/orders/CartBar";
import { useCart, buildQtyByItem } from "@/features/order/cart";
import { readMenuLang, storeMenuLang } from "@/features/menu/lang-store";
import { storeLastMenuSlug } from "@/features/menu/last-menu-store";
import {
  tableFromSearch,
  tableQuerySuffix,
} from "@/features/menu/table-param";

/**
 * Interactive island inside the server-rendered public menu page.
 *
 * The page itself (`/menu/[slug]/page.tsx`) is a server component: it fetches
 * the menu and paints the owner's theme on first paint, so there is no loading
 * skeleton and no light-before-dark flash. Everything that needs the browser —
 * the localStorage cart, the persisted language choice — lives here and
 * hydrates onto the server HTML without refetching the menu.
 */
export default function PublicMenuClient({
  menu,
  slug,
}: {
  menu: menuType;
  slug: string;
}) {
  const { strings: s } = usePublicStrings();
  const cart = useCart(slug);
  const router = useRouter();
  const dispatch = useAppDispatch();
  // A quiet refresh that landed while this page is open (same slug, same
  // language) replaces the server-painted menu; anything else — another menu,
  // another language, a failure — leaves the painted menu standing.
  const freshMenu = useAppSelector((state) => state.menu.menu);
  const langOf = (m: menuType) =>
    m.lang || m.defaultLanguage || DEFAULT_MENU_LANGUAGE;
  const lang = langOf(menu);
  const displayMenu =
    freshMenu && freshMenu.slug === slug && langOf(freshMenu) === lang
      ? freshMenu
      : menu;
  const [isOffline, setIsOffline] = useState(false);
  // QR table is browser state: reading it in an initializer made the server
  // HTML (always "") disagree with the first client render (?table=12) and
  // raised a hydration error. Start empty on both sides, then apply it after
  // mount — language and checkout hrefs pick it up on the following render.
  const [table, setTable] = useState("");
  const redirected = useRef(false);

  useEffect(() => {
    setTable(tableFromSearch(window.location.search));
  }, []);

  useEffect(() => {
    storeMenuLang(slug, lang);
  }, [slug, lang]);

  useEffect(() => {
    storeLastMenuSlug(slug);
  }, [slug]);

  /*
   * Quiet background refresh (issue #66): the server-painted menu renders
   * immediately — no loader — and this refresh only ever swaps in a newer copy
   * of the same menu in the same language. It never toasts: a failure (most
   * often the network being gone) just keeps the last-good menu on screen.
   * The thunk rejects locally for public routes, so a visitor is never
   * logged out by it.
   *
   * Single-language limitation (documented, not drift): the thunk fetches the
   * default language (`GET /menu/public/:slug` with no `?lang`), so a visitor
   * on `?lang=en|ar|tr` keeps the server-painted menu until a same-language
   * answer arrives — the `displayMenu` guard above discards anything else.
   * Threading `lang` into the thunk would ripple into the dashboard callers of
   * `getPublicMenu`; offline non-default languages are still covered by the
   * service-worker shell + API caches from the last online visit.
   */
  useEffect(() => {
    dispatch(getPublicMenu(slug));
  }, [dispatch, slug]);

  // Offline badge + re-refresh the moment the network comes back.
  useEffect(() => {
    setIsOffline(!navigator.onLine);
    const markOffline = () => setIsOffline(true);
    const markOnline = () => {
      setIsOffline(false);
      dispatch(getPublicMenu(slug));
    };
    window.addEventListener("offline", markOffline);
    window.addEventListener("online", markOnline);
    return () => {
      window.removeEventListener("offline", markOffline);
      window.removeEventListener("online", markOnline);
    };
  }, [dispatch, slug]);

  /*
   * Returning visitor with a stored non-default language opening a bare URL:
   * the server already painted the default language, so replace the URL once
   * and let the server re-render in the stored language. Skipped when `?lang=`
   * is present (an explicit choice always wins) and when the stored code is
   * not enabled on this menu.
   */
  useEffect(() => {
    if (redirected.current) return;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.has("lang")) return;
      // This effect can run before the table state is applied, so read the
      // current URL here rather than losing the QR table on the redirect.
      const currentTable = tableFromSearch(window.location.search);
      const stored = readMenuLang(slug);
      const enabled = displayMenu.languages?.length
        ? displayMenu.languages
        : [DEFAULT_MENU_LANGUAGE];
      if (stored && stored !== lang && enabled.includes(stored)) {
        redirected.current = true;
        router.replace(
          `/menu/${encodeURIComponent(slug)}?lang=${encodeURIComponent(stored)}${tableQuerySuffix(currentTable)}`
        );
      }
    } catch {
      // Storage or navigation unavailable — the painted language stands.
    }
  }, [slug, lang, displayMenu.languages, router]);

  const availableLanguages = displayMenu.languages?.length
    ? displayMenu.languages
    : [DEFAULT_MENU_LANGUAGE];

  // One resolved appearance for every consumer on this page: the menu
  // renderer, the floating chrome and the cart bar all read the same
  // theme+tone+accent+card-style instead of each re-testing theme ids.
  const appearance = resolveMenuAppearance(displayMenu);
  // The theme is the owner's choice: the visitor's OS dark mode must not
  // repaint it. `chrome` carries the color-scheme and the class the `dark`
  // variant in globals.css reacts to.
  const chrome = menuThemeChrome(appearance.theme);
  const dark = appearance.tone === "dark";
  // The accent reaches every child as two custom properties, so components
  // use static arbitrary utilities (`bg-[color:var(--menu-accent)]`) instead
  // of building a Tailwind class from a variable value.
  const accentStyle = {
    "--menu-accent": appearance.accentHex,
    "--menu-accent-on": appearance.accentOnHex,
    "--menu-accent-text": appearance.accentTextHex,
  } as CSSProperties;

  // Free-plan owners keep a readable menu but lose the ordering capability,
  // so the cart is never wired and the cart bar never renders for them.
  const orderingEnabled = displayMenu.orderingEnabled !== false;

  /*
   * Option groups for the stepper, without touching the theme renderer: it
   * passes `cart` through opaquely, and `QuantityStepper` reads
   * `cart.getOptionGroups(itemId)` — so the lookup lives here, against the
   * painted menu, and legacy items (no `optionGroups`) resolve to `[]`.
   */
  const itemById = useMemo(() => {
    const map = new Map<string, ItemOptionGroupType[]>();
    for (const category of displayMenu.categories ?? []) {
      for (const item of category.items ?? []) {
        map.set(item.id, item.optionGroups ?? []);
      }
    }
    return map;
  }, [displayMenu]);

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

  // The two floating links share one shell; only the corner differs. Their
  // hover is the resolved accent, not a hardcoded amber/ember branch.
  const floatingLinkClass = `fixed top-3 z-30 inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium border shadow-sm transition motion-reduce:transition-none hover:bg-[color:var(--menu-accent)] hover:text-[color:var(--menu-accent-on)] hover:border-[color:var(--menu-accent)] ${
    dark
      ? "bg-night-800 border-white/10 text-stone-300"
      : "bg-white border-stone-200 text-stone-700"
  }`;

  return (
    <div
      data-menu-theme={appearance.theme}
      data-menu-accent={appearance.accent}
      data-menu-card-style={appearance.cardStyle}
      className={`public-menu-root pb-32 ${chrome.className}`}
      style={{ colorScheme: chrome.colorScheme, ...accentStyle }}
    >
      <Link href="/orders" className={`${floatingLinkClass} left-3`}>
        <History size={16} />
        {s.orders_my}
      </Link>
      <Link
        href={`/menu/${encodeURIComponent(slug)}/complaint?lang=${encodeURIComponent(lang)}`}
        className={`${floatingLinkClass} right-3`}
      >
        <MessageSquareWarning size={16} />
        {s.complaint_menu_link}
      </Link>
      {/*
        Offline badge (issue #66): the menu on screen is the last-good cached
        copy. Text comes from `menu_offline_badge` in all four locales.
        RTL comes from the page root; the icon+text flex row mirrors with it.
        The border/icon follow the resolved accent, the surface follows tone.
      */}
      {isOffline && (
        <div
          role="status"
          className={`mx-4 mt-4 flex items-center justify-center gap-2 rounded-2xl border px-4 py-2.5 text-sm transition motion-reduce:transition-none border-[color:var(--menu-accent)] ${
            dark ? "bg-night-800 text-stone-200" : "bg-white text-stone-700"
          }`}
        >
          <WifiOff size={16} className="text-[color:var(--menu-accent)]" />
          {s.menu_offline_badge}
        </div>
      )}
      {!orderingEnabled && (
        <div
          className={`mx-4 mt-4 rounded-2xl border px-4 py-3 text-sm shadow-sm border-[color:var(--menu-accent)] ${
            dark ? "bg-night-800 text-stone-200" : "bg-sand-50 text-stone-700"
          }`}
        >
          {s.menu_ordering_disabled}
        </div>
      )}
      <PublicMenuRenderer
        menu={displayMenu}
        cart={orderingEnabled ? themeCart : null}
        quantities={orderingEnabled ? quantities : null}
      />

      {/*
        Recommendation strip (issue #182, slice 2 of parent #158). Isolated
        mount: this block shares nothing with the ItemRating mount from slice
        2 of #155 except the file, so landing order decides rebase conflicts.
        The strip fetches itself after its dwell timer and renders null until
        its answer arrives, so the painted menu never waits on it. It gets the
        same `themeCart` as the renderer (#221), so an add from a card lands
        in the one cart the bar below renders; a free-plan menu passes null
        and the strip offers no add.
      */}
      <RecommendationStrip
        menu={displayMenu}
        cart={orderingEnabled ? themeCart : null}
      />

      {/*
        Ordering-guide link (public help center): a constant public URL —
        no slug, table, token or language suffix — styled from the inherited
        theme chrome (currentColor at reduced opacity), so it sits quietly
        under all six themes without bringing its own surface.
      */}
      <div className="px-4 pt-6 pb-2 text-center">
        <Link
          href="/help/customers"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium opacity-70 transition-opacity motion-reduce:transition-none hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
        >
          <BookOpen size={16} />
          {s.menu_help_guide}
        </Link>
      </div>

      {/*
        One fixed dock for everything that floats at the bottom. The language
        pills and the cart bar used to be two independent `bottom-*` overlays
        that fought over the same corner and jumped when the cart appeared; a
        single stacking container cannot overlap, and the page's bottom padding
        above is a constant so nothing reflows when the cart fills or empties.
        Language switches are plain links (`?lang=`): the server re-renders the
        menu in that language, so the first paint is already translated.
      */}
      <div className="fixed bottom-4 inset-x-0 z-40 flex flex-col items-center gap-2 pointer-events-none px-4">
        {availableLanguages.length > 1 && (
          <nav
            className={`pointer-events-auto flex items-center gap-1 rounded-full border shadow-lg px-2 py-1.5 ${
              dark
                ? "bg-night-800 border-white/10"
                : "bg-white border-stone-200"
            }`}
          >
            {availableLanguages.map((code) => (
              <Link
                key={code}
                href={`/menu/${encodeURIComponent(slug)}?lang=${encodeURIComponent(code)}${tableQuerySuffix(table)}`}
                aria-current={code === lang ? "true" : undefined}
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition motion-reduce:transition-none ${
                  code === lang
                    ? "bg-[color:var(--menu-accent)] text-[color:var(--menu-accent-on)]"
                    : dark
                      ? "text-stone-300 hover:bg-white/5"
                      : "text-stone-600 hover:bg-stone-100"
                }`}
              >
                {/* Native labels on purpose: these buttons ARE the switcher, so
                    each one has to be readable in its own language. */}
                {languageLabel(code)}
              </Link>
            ))}
          </nav>
        )}
        {orderingEnabled && (
          <CartBar
            lines={cart.lines}
            count={cart.count}
            subtotal={cart.subtotal}
            setQty={cart.setQty}
            remove={cart.remove}
            clear={cart.clear}
            variant={dark ? "dark" : "light"}
            checkoutHref={`/menu/${encodeURIComponent(slug)}/checkout?lang=${lang}${tableQuerySuffix(table)}`}
          />
        )}
      </div>
    </div>
  );
}
