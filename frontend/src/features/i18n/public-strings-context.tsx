"use client";

import { createContext, useContext, useMemo } from "react";
import { languageDir } from "@/features/menu/languages";
import { publicStrings, type PublicStrings } from "./public-strings";

export interface PublicStringsValue {
  /** The active menu language code, echoed back for `document.title` etc. */
  lang: string;
  /** `PUBLIC_STRINGS[lang]`, already resolved to Persian on an unknown code. */
  strings: PublicStrings;
  /**
   * Writing direction for the menu language, from `languageDir(lang)`.
   *
   * The three theme components are three levels below the page root and used to
   * hardcode `dir="rtl"`, which forced RTL on an English or Turkish menu. They
   * read `dir` from here instead — the page root already sets the same value, so
   * this is one source of truth, not a second opinion.
   */
  dir: "rtl" | "ltr";
}

const PublicStringsContext = createContext<PublicStringsValue | null>(null);

/**
 * Used when no provider is mounted.
 *
 * Today only `/menu/[slug]/page.tsx` mounts one, and it is the only renderer of
 * the three themes — but the themes are reusable components, so reading the
 * context must degrade to Persian rather than throw: a `null` here would take a
 * whole menu page down over a missing label.
 */
const FALLBACK: PublicStringsValue = {
  lang: "fa",
  strings: publicStrings("fa"),
  dir: "rtl",
};

/**
 * Wraps a customer-facing page in the menu's chosen language.
 *
 * Placed by the public pages (`/menu/[slug]`, and by anything else that renders
 * a menu or its cart), never by the dashboard: the dashboard stays Persian on
 * purpose, so it must not mount this.
 */
export function PublicStringsProvider({
  lang,
  children,
}: {
  lang: string | null | undefined;
  children: React.ReactNode;
}) {
  const value = useMemo<PublicStringsValue>(
    () => ({
      lang: lang ?? "fa",
      strings: publicStrings(lang),
      dir: languageDir(lang ?? "fa"),
    }),
    [lang]
  );

  return (
    <PublicStringsContext.Provider value={value}>
      {children}
    </PublicStringsContext.Provider>
  );
}

/**
 * Read the active menu language's strings, direction and code.
 *
 * Falls back to Persian instead of throwing when no provider is mounted — see
 * {@link FALLBACK}.
 */
export function usePublicStrings(): PublicStringsValue {
  return useContext(PublicStringsContext) ?? FALLBACK;
}