"use client";

import { memo } from "react";
import { normalizeMenuTheme } from "@/features/menu/themes";
import ClassicMenuTheme from "./ClassicMenuTheme";
import MidnightMenuTheme from "./MidnightMenuTheme";
import GardenMenuTheme from "./GardenMenuTheme";
import type { PublicMenuProps } from "./types";

/**
 * Render a public menu with the theme the owner selected.
 *
 * Deliberately prop-only: the three themes read their strings and their `dir`
 * from `PublicStringsProvider` (see `@/features/i18n/public-strings-context`),
 * which `/menu/[slug]/page.tsx` mounts around this component. That is why no
 * `lang` prop is threaded through here — the themes sit three levels down and
 * prop-drilling a string bag to all three of them is what made the chrome
 * Persian-only in the first place.
 */
export default memo(function PublicMenuRenderer({ menu, cart, quantities }: PublicMenuProps) {
  const theme = normalizeMenuTheme(menu.theme);
  if (theme === "midnight") return <MidnightMenuTheme menu={menu} cart={cart} quantities={quantities} />;
  if (theme === "garden") return <GardenMenuTheme menu={menu} cart={cart} quantities={quantities} />;
  return <ClassicMenuTheme menu={menu} cart={cart} quantities={quantities} />;
});