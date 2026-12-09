import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { PUBLIC_STRINGS, publicStrings } from "./public-strings";
import { languageDir, MENU_LANGUAGES } from "@/features/menu/languages";

/**
 * Decision lock for issue #129.
 *
 * The mechanism is the hand-written typed dictionary in this folder — not
 * `react-i18next` and not separate `fa.json`/`en.json` files. This spec pins
 * that decision so a future change cannot silently reintroduce the dependency
 * or drop a locale. Pure helpers only.
 */

const FRONTEND_ROOT = path.resolve(process.cwd());

function readPackageJson(): Record<string, unknown> {
  const raw = fs.readFileSync(
    path.join(FRONTEND_ROOT, "package.json"),
    "utf8"
  );
  const pkg = JSON.parse(raw) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  return { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
}

describe("i18n foundation decision (#129)", () => {
  it("keeps fa as the verbatim source with en alongside it", () => {
    expect(Object.keys(PUBLIC_STRINGS.fa).length).toBeGreaterThan(0);
    expect(Object.keys(PUBLIC_STRINGS.en).sort()).toEqual(
      Object.keys(PUBLIC_STRINGS.fa).sort()
    );
  });

  it("falls back to fa on unknown or missing lang", () => {
    expect(publicStrings(null)).toBe(PUBLIC_STRINGS.fa);
    expect(publicStrings(undefined)).toBe(PUBLIC_STRINGS.fa);
    expect(publicStrings("xx")).toBe(PUBLIC_STRINGS.fa);
    expect(publicStrings("fa")).toBe(PUBLIC_STRINGS.fa);
  });

  it("maps the four menu languages to a direction", () => {
    expect(languageDir("fa")).toBe("rtl");
    expect(languageDir("en")).toBe("ltr");
    expect(MENU_LANGUAGES.map((l) => l.code).sort()).toEqual(
      ["ar", "en", "fa", "tr"]
    );
  });

  it("does not depend on react-i18next", () => {
    const deps = readPackageJson();
    expect(deps["react-i18next"]).toBeUndefined();
    expect(deps["i18next"]).toBeUndefined();
    expect(deps["react-intl"]).toBeUndefined();
  });
});
