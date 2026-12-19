"use client";

import { memo } from "react";
import MenuThemeView from "./MenuThemeView";
import type { PublicMenuProps } from "./types";

/**
 * Render a public menu with the theme the owner selected.
 *
 * Deliberately prop-only: `MenuThemeView` reads its strings and its `dir`
 * from `PublicStringsProvider` (see
 * `@/features/i18n/public-strings-context`), which `/menu/[slug]/page.tsx`
 * mounts around this component. No `lang` prop is threaded through here.
 *
 * Kept as its own module because the page imports it by name, and because it
 * is the stable seam if a preview ever needs to render one theme in isolation.
 */
export default memo(function PublicMenuRenderer({
  menu,
  cart,
  quantities,
}: PublicMenuProps) {
  return <MenuThemeView menu={menu} cart={cart} quantities={quantities} />;
});
