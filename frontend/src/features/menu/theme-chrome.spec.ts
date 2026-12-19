import { describe, expect, it } from "vitest";
import { menuThemeChrome } from "./theme-chrome";

/**
 * The public-menu themes are the owner's palette, not dashboard chrome, so the
 * visitor's OS dark mode must never repaint them (#115). `menuThemeChrome`
 * carries that decision into the CSS: only midnight is dark.
 */
describe("menuThemeChrome", () => {
  it("keeps OS dark mode out of the light themes", () => {
    expect(menuThemeChrome("classic")).toEqual({
      colorScheme: "light",
      className: "menu-theme-light",
    });
    expect(menuThemeChrome("garden")).toEqual({
      colorScheme: "light",
      className: "menu-theme-light",
    });
  });

  it("keeps midnight dark because the owner chose it", () => {
    expect(menuThemeChrome("midnight")).toEqual({
      colorScheme: "dark",
      className: "dark",
    });
  });

  it("falls back to the classic light theme for stale values", () => {
    expect(menuThemeChrome(undefined)).toEqual(menuThemeChrome("classic"));
    expect(menuThemeChrome("no-such-theme")).toEqual(menuThemeChrome("classic"));
  });
});

/*
 * WCAG 2.x contrast, pure and local to the spec. The theme palette lives in
 * Tailwind classes, so the hex values are repeated here from the Tailwind
 * palette (and the DS overrides in `app/globals.css`) to lock the readable
 * pairs of the classic theme. Keep this table in sync with the classic entry
 * in `components/menus/themes/theme-specs.ts`.
 */
function channel(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(foreground: string, background: string): number {
  const [light, dark] = [luminance(foreground), luminance(background)].sort(
    (a, b) => b - a
  );
  return (light + 0.05) / (dark + 0.05);
}

const MIN_TEXT_CONTRAST = 4.5;

const CLASSIC_TEXT_PAIRS = [
  { name: "page body", foreground: "#36281e", background: "#fffbeb" },
  { name: "hero title", foreground: "#241a13", background: "#f0e1ce" },
  { name: "hero description", foreground: "#7a6350", background: "#fffbeb" },
  { name: "search text", foreground: "#241a13", background: "#ffffff" },
  { name: "search placeholder", foreground: "#7a6350", background: "#ffffff" },
  { name: "category pill", foreground: "#513f31", background: "#ffffff" },
  {
    name: "active category pill",
    foreground: "#ffffff",
    background: "#6f4a32",
  },
  { name: "category heading", foreground: "#241a13", background: "#f6efe4" },
  {
    name: "category item count",
    foreground: "#7a6350",
    background: "#f6efe4",
  },
  { name: "item name", foreground: "#36281e", background: "#ffffff" },
  { name: "item description", foreground: "#7a6350", background: "#ffffff" },
  { name: "item price", foreground: "#4a3020", background: "#ffffff" },
  { name: "unavailable badge", foreground: "#b91c1c", background: "#fef2f2" },
  { name: "footer", foreground: "#7a6350", background: "#fffbeb" },
  { name: "empty state", foreground: "#7a6350", background: "#fffbeb" },
];

describe("classic menu theme palette", () => {
  it.each(CLASSIC_TEXT_PAIRS)("$name is at least 4.5:1", (pair) => {
    expect(
      contrast(pair.foreground, pair.background),
      `${pair.name}: ${pair.foreground} on ${pair.background}`
    ).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
  });
});
