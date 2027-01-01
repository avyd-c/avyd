"use client";

import { Coffee } from "lucide-react";
import {
  MENU_THEME_OPTIONS,
  type MenuThemeId,
} from "@/features/menu/themes";
import {
  menuAccentMeta,
  resolveMenuAppearance,
  type MenuAccentId,
  type MenuCardStyleId,
} from "@/features/menu/appearance";
import { formatPrice } from "@/libs/price";
import { cn } from "@/libs/utils";
import {
  previewItemsFor,
  withAlpha,
  type MenuPreviewItem,
} from "./appearance-state";

export type { MenuPreviewItem };

interface MenuAppearancePreviewProps {
  theme?: MenuThemeId;
  accent?: MenuAccentId | null;
  cardStyle?: MenuCardStyleId | null;
  menuName?: string;
  categoryName?: string;
  items?: MenuPreviewItem[];
  /** Tighter spacing for the review step. */
  compact?: boolean;
  /**
   * The «سفارش» pill. The wizard review shows it (ordering lives there);
   * the menu editor's appearance tab hides it because ordering is a plan
   * capability, not part of the appearance being previewed.
   */
  showOrderAction?: boolean;
  className?: string;
}

/**
 * A realistic mini menu painted with the current appearance.
 *
 * The shell is dashboard chrome (stone surfaces, `dark:` pairs); only the inner
 * menu card uses the customer palette, because it is a picture of what the
 * diner will see. Colours arrive as inline styles from the theme catalog and
 * the resolved accent, never as DS utilities, and every flexible line is
 * `min-w-0` + truncated so the preview holds at 300px in RTL.
 */
export function MenuAppearancePreview({
  theme = "classic",
  accent = null,
  cardStyle = null,
  menuName = "منوی من",
  categoryName,
  items,
  compact = false,
  showOrderAction = true,
  className,
}: MenuAppearancePreviewProps) {
  const resolved = resolveMenuAppearance({ theme, accent, cardStyle });
  const palette =
    MENU_THEME_OPTIONS.find((option) => option.id === resolved.theme)?.preview ??
    MENU_THEME_OPTIONS[0].preview;
  const themeLabel =
    MENU_THEME_OPTIONS.find((option) => option.id === resolved.theme)?.label ??
    resolved.theme;
  const accentLabel = menuAccentMeta(resolved.accent).label;
  const previewItems = previewItemsFor(items);
  const category = categoryName?.trim() || "نوشیدنی‌های گرم";

  const surfaceStyle = { backgroundColor: palette.surface };
  const accentText = { color: resolved.accentTextHex };

  const itemCard = (item: MenuPreviewItem, index: number) => {
    if (resolved.cardStyle === "grid") {
      return (
        <div
          key={`${item.name}-${index}`}
          className="min-w-0 overflow-hidden rounded-lg"
          style={surfaceStyle}
        >
          <div
            className="flex h-12 items-center justify-center"
            style={{ backgroundColor: withAlpha(resolved.accentHex, 0.18) }}
          >
            <span
              aria-hidden="true"
              className="flex h-6 w-6 items-center justify-center rounded-full"
              style={{
                border: `2px solid ${resolved.accentHex}`,
                color: resolved.accentHex,
              }}
            >
              <Coffee size={12} />
            </span>
          </div>
          <div className="space-y-0.5 p-1.5">
            <p
              className="truncate text-xs font-semibold"
              style={{ color: palette.text }}
            >
              {item.name}
            </p>
            <p className="truncate text-xs" style={accentText}>
              {formatPrice(item.price)}
            </p>
          </div>
        </div>
      );
    }

    if (resolved.cardStyle === "compact") {
      return (
        <div
          key={`${item.name}-${index}`}
          className="flex min-w-0 items-center justify-between gap-2 rounded-lg px-2 py-1.5"
          style={surfaceStyle}
        >
          <p
            className="min-w-0 truncate text-xs font-medium"
            style={{ color: palette.text }}
          >
            {item.name}
          </p>
          <span className="shrink-0 text-xs" style={accentText}>
            {formatPrice(item.price)}
          </span>
        </div>
      );
    }

    return (
      <div
        key={`${item.name}-${index}`}
        className="flex min-w-0 items-center gap-2 rounded-lg p-1.5"
        style={surfaceStyle}
      >
        <span
          aria-hidden="true"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
          style={{ backgroundColor: withAlpha(resolved.accentHex, 0.16) }}
        >
          <span
            className="flex h-4 w-4 items-center justify-center rounded-full"
            style={{
              border: `2px solid ${resolved.accentHex}`,
              color: resolved.accentHex,
            }}
          >
            <Coffee size={8} />
          </span>
        </span>
        <div className="min-w-0 flex-1">
          <p
            className="truncate text-xs font-semibold"
            style={{ color: palette.text }}
          >
            {item.name}
          </p>
          {item.description && (
            <p
              className="truncate text-xs"
              style={{ color: palette.text, opacity: 0.65 }}
            >
              {item.description}
            </p>
          )}
        </div>
        <span
          className="shrink-0 text-xs font-medium"
          style={accentText}
        >
          {formatPrice(item.price)}
        </span>
      </div>
    );
  };

  return (
    <div
      className={cn(
        "min-w-0 rounded-2xl border border-stone-200 bg-white p-2 shadow-sm dark:border-white/10 dark:bg-night-900",
        className
      )}
    >
      <div
        role="img"
        aria-label={`پیش‌نمایش منو با قالب ${themeLabel} و رنگ ${accentLabel}`}
        dir="rtl"
        className={cn(
          "w-full min-w-0 overflow-hidden rounded-xl",
          compact ? "space-y-2 p-2.5" : "space-y-3 p-3"
        )}
        style={{ backgroundColor: palette.background, color: palette.text }}
      >
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-bold">{menuName}</p>
            <p className="truncate text-xs opacity-70">منوی آنلاین</p>
          </div>
          {showOrderAction && (
            <span
              className="shrink-0 rounded-full px-2 py-1 text-xs font-semibold"
              style={{
                backgroundColor: resolved.accentHex,
                color: resolved.accentOnHex,
              }}
            >
              سفارش
            </span>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              aria-hidden="true"
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: resolved.accentHex }}
            />
            <p className="truncate text-xs font-semibold">{category}</p>
          </div>
          <div
            className={cn(
              "min-w-0",
              resolved.cardStyle === "grid"
                ? "grid grid-cols-2 gap-1.5"
                : "space-y-1.5"
            )}
          >
            {previewItems.map(itemCard)}
          </div>
        </div>
      </div>
    </div>
  );
}
