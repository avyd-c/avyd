import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  PUBLIC_STRINGS,
  formatString,
  publicStrings,
} from "./public-strings";
import { languageDir, MENU_LANGUAGES } from "@/features/menu/languages";
import {
  formatNumberFor,
  formatPriceFor,
  publicLocaleFor,
} from "@/libs/price";
import {
  formatDateTimeFor,
  formatRecordedAtFor,
  formatRelativeFor,
  orderStatusLabelFor,
  orderTypeLabelFor,
  ORDER_STATUSES,
  ORDER_TYPES,
} from "@/features/order/constants";

/**
 * DS v2 §10-C lock for issue #172 (customer surfaces: themes, cart, checkout,
 * my-orders, tracking).
 *
 * - Every visible customer string comes from the dictionary (`fa` verbatim
 *   source) and is reached through `usePublicStrings()` + the `*For` helpers,
 *   never hardcoded and never via a manual `dir`.
 * - The fa-pinned dashboard originals stay untouched and the provider is never
 *   mounted in the dashboard.
 * - Pure helpers only — see `CONVENTIONS-frontend.md`.
 */

const SRC_ROOT = path.resolve(process.cwd(), "src");

function read(rel: string): string {
  return fs.readFileSync(path.join(SRC_ROOT, rel), "utf8");
}

function stripComments(text: string): string {
  // Remove `/* ... */` blocks and `// ...` lines so Persian inside a comment
  // (digit tables, quoted labels in a "why" note) never counts as a rendered
  // string. What remains is code + JSX text — the only place a hardcoded
  // customer string can hide.
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|\s)\/\/.*$/gm, "$1");
}

const PERSIAN = /[\u0600-\u06FF]/;

// Scope from the issue: the five customer areas. `PublicMenuClient` renders
// inside `/menu/[slug]` (language pills, ordering-disabled banner, cart dock),
// so it is scanned with them even though it lives one folder up.
const SCOPE_FILES = [
  "app/menu/[slug]/page.tsx",
  "app/menu/[slug]/checkout/page.tsx",
  "app/menu/[slug]/checkout/CheckoutClient.tsx",
  "app/menu/[slug]/complaint/page.tsx",
  "app/complaint/[token]/page.tsx",
  "components/menus/PublicMenuClient.tsx",
  "components/menus/BusinessInfo.tsx",
  "components/menus/themes/PublicMenuRenderer.tsx",
  "components/menus/themes/ClassicMenuTheme.tsx",
  "components/menus/themes/MidnightMenuTheme.tsx",
  "components/menus/themes/GardenMenuTheme.tsx",
  "components/orders/CartBar.tsx",
  "app/orders/page.tsx",
  "app/order/track/[id]/page.tsx",
  "app/order/payment/callback/page.tsx",
  "app/order/payment/result/page.tsx",
];

describe("DS v2 §10-C customer surfaces (#172)", () => {
  it("has the ordering-disabled banner in all four locales", () => {
    for (const locale of ["fa", "en", "ar", "tr"] as const) {
      expect(
        PUBLIC_STRINGS[locale].menu_ordering_disabled,
        `${locale}.menu_ordering_disabled`
      ).toBeTruthy();
    }
    expect(PUBLIC_STRINGS.fa.menu_ordering_disabled).toBe(
      "ثبت سفارش آنلاین در این منو فعال نیست."
    );
    // No placeholders on this key — every locale must agree.
    for (const locale of ["fa", "en", "ar", "tr"] as const) {
      expect(
        [...PUBLIC_STRINGS[locale].menu_ordering_disabled.matchAll(/\{(\w+)\}/g)],
        locale
      ).toEqual([]);
    }
  });

  it("renders the sample menu chrome in fa/en/ar/tr with no hardcoded Persian", () => {
    const sampleCount = 3;
    for (const locale of ["fa", "en", "ar", "tr"] as const) {
      const s = publicStrings(locale);
      const rendered = [
        s.menu_search_placeholder,
        s.menu_search_placeholder_short,
        s.menu_all_categories,
        s.menu_no_results,
        s.menu_empty,
        formatString(s.menu_items_count, {
          count: formatNumberFor(locale, sampleCount),
        }),
        formatString(s.menu_categories_count, {
          count: formatNumberFor(locale, sampleCount),
        }),
        s.menu_unavailable,
        s.menu_digital_menu,
        formatString(s.menu_footer_classic, { name: "Sample" }),
        formatString(s.menu_footer_midnight, { name: "Sample" }),
        formatString(s.menu_footer_garden, { name: "Sample" }),
        s.menu_not_found_title,
        s.menu_not_found_body,
        s.menu_error_title,
        s.menu_error_body,
        s.cart_add,
        s.cart_checkout,
        formatString(s.cart_items_count, {
          count: formatNumberFor(locale, sampleCount),
        }),
        formatString(s.cart_removed, { name: "Sample" }),
        s.cart_empty_short,
        s.checkout_title,
        s.checkout_total,
        formatString(s.checkout_submit, {
          type: orderTypeLabelFor(locale, "dine_in"),
        }),
        s.checkout_success_title,
        s.orders_my,
        s.orders_empty_short,
        formatString(s.orders_recorded_at, {
          relative: formatRelativeFor(locale, new Date().toISOString()),
          absolute: formatDateTimeFor(locale, new Date().toISOString()),
        }),
        s.track_order,
        formatString(s.track_current_status, {
          status: orderStatusLabelFor(locale, "pending"),
        }),
        s.track_items_title,
        formatString(s.track_order_type_line, {
          type: orderTypeLabelFor(locale, "takeaway"),
        }),
        s.track_cancel_title,
        s.common_back_home,
        s.common_back_to_menu,
        s.common_retry,
        s.menu_ordering_disabled,
      ];
      for (const text of rendered) {
        expect(text, `${locale}: ${text}`).toBeTruthy();
      }
      if (locale === "en" || locale === "tr") {
        for (const text of rendered) {
          expect(text, `${locale}: ${text}`).not.toMatch(PERSIAN);
        }
      }
    }
  });

  it("formats money/numbers/statuses/dates per locale without throwing", () => {
    for (const locale of ["fa", "en", "ar", "tr"] as const) {
      expect(() => formatPriceFor(locale, 185000)).not.toThrow();
      expect(() => formatNumberFor(locale, 3)).not.toThrow();
      expect(formatPriceFor(locale, 185000)).toBeTruthy();
      expect(formatNumberFor(locale, 3)).toBeTruthy();
      for (const status of ORDER_STATUSES) {
        expect(orderStatusLabelFor(locale, status)).toBeTruthy();
      }
      for (const type of ORDER_TYPES) {
        expect(orderTypeLabelFor(locale, type)).toBeTruthy();
      }
      const iso = new Date("2026-10-26T14:30:00.000Z").toISOString();
      expect(formatDateTimeFor(locale, iso)).not.toBe("—");
      expect(formatRelativeFor(locale, iso)).toBeTruthy();
      expect(formatRecordedAtFor(locale, iso)).toBeTruthy();
      expect(publicLocaleFor(locale)).toBeTruthy();
    }
    // Unknown codes fall through rather than blanking.
    expect(orderStatusLabelFor("xx", "pending")).toBe(
      PUBLIC_STRINGS.fa.order_status_pending
    );
    expect(orderStatusLabelFor("en", "no-such-status")).toBe("no-such-status");
    expect(formatPriceFor(null, 10)).toBe(formatPriceFor("fa", 10));
  });

  it("maps all four menu languages to a direction", () => {
    expect(languageDir("fa")).toBe("rtl");
    expect(languageDir("ar")).toBe("rtl");
    expect(languageDir("en")).toBe("ltr");
    expect(languageDir("tr")).toBe("ltr");
    expect(MENU_LANGUAGES.map((l) => l.code).sort()).toEqual(
      ["ar", "en", "fa", "tr"]
    );
  });

  it("has no hardcoded Persian in the customer scope (code, not comments)", () => {
    const hits: string[] = [];
    for (const rel of SCOPE_FILES) {
      const text = stripComments(read(rel));
      // String literals and JSX text that survived comment-stripping.
      const lines = text.split("\n");
      lines.forEach((line, i) => {
        if (PERSIAN.test(line)) hits.push(`${rel}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(hits).toEqual([]);
  });

  it("reaches customer strings through the hook and helpers, not manual dir", () => {
    // Every customer surface reads `usePublicStrings()`; none hardcodes `dir`.
    const hookUsers = [
      "components/menus/themes/ClassicMenuTheme.tsx",
      "components/menus/themes/MidnightMenuTheme.tsx",
      "components/menus/themes/GardenMenuTheme.tsx",
      "components/orders/CartBar.tsx",
      "components/menus/PublicMenuClient.tsx",
      "app/menu/[slug]/complaint/page.tsx",
      "app/complaint/[token]/page.tsx",
      "features/complaint/forms/ComplaintForm.tsx",
      "app/menu/[slug]/checkout/CheckoutClient.tsx",
      "app/orders/page.tsx",
      "app/order/track/[id]/page.tsx",
      "app/order/payment/callback/page.tsx",
      "app/order/payment/result/page.tsx",
    ];
    for (const rel of hookUsers) {
      expect(read(rel), rel).toContain("usePublicStrings()");
    }
    for (const rel of SCOPE_FILES) {
      const text = stripComments(read(rel));
      expect(text, `${rel} hardcoded rtl`).not.toContain('dir="rtl"');
      expect(text, `${rel} hardcoded ltr`).not.toContain("dir='rtl'");
    }
    // Quantities and tallies go through `formatNumberFor`, prices through
    // `formatPriceFor` — a raw `{qty}` or `{count: cat.items.length}` would
    // print Latin digits on a Persian menu.
    for (const rel of [
      "components/menus/themes/ClassicMenuTheme.tsx",
      "components/menus/themes/MidnightMenuTheme.tsx",
      "components/menus/themes/GardenMenuTheme.tsx",
    ]) {
      expect(read(rel), rel).toContain("formatNumberFor");
      expect(read(rel), rel).toContain("formatPriceFor");
    }
    expect(read("components/orders/CartBar.tsx")).toContain("formatNumberFor");
    expect(
      read("app/menu/[slug]/checkout/CheckoutClient.tsx")
    ).toContain("formatNumberFor");
  });

  it("leaves the fa-pinned dashboard originals alone and out of the dashboard", () => {
    // Dashboard pages never mount the provider and never import the dictionary.
    const dashboardFiles = [
      "app/dashboard/orders/page.tsx",
      "app/dashboard/page.tsx",
    ];
    for (const rel of dashboardFiles) {
      const text = read(rel);
      expect(text, rel).not.toContain("PublicStringsProvider");
      expect(text, rel).not.toContain("features/i18n");
    }
    // The dashboard still formats with its Persian-pinned helpers.
    expect(read("app/dashboard/orders/page.tsx")).toContain("formatPrice(");
    expect(read("app/dashboard/orders/page.tsx")).toContain("orderStatusLabel(");
  });
});
