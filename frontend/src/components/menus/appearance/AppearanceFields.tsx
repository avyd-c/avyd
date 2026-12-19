"use client";

import { Control, Controller, useWatch } from "react-hook-form";
import {
  THEME_DEFAULT_ACCENT,
  THEME_DEFAULT_CARD_STYLE,
  normalizeMenuAccent,
  normalizeMenuCardStyle,
} from "@/features/menu/appearance";
import { normalizeMenuTheme } from "@/features/menu/themes";
import { AccentPicker } from "./AccentPicker";
import { CardStylePicker } from "./CardStylePicker";

interface AppearanceFieldProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  /** Field that holds the raw accent/card-style override (`null` = theme decides). */
  name: string;
  /** Field that holds the theme, watched to resolve the displayed default. */
  themeName: string;
  label?: string;
  compact?: boolean;
}

/**
 * `accent` as a form field.
 *
 * The form stores the raw override (`undefined`/`null` = follow the theme), so
 * an untouched menu stays clean for the dirty check; the picker is shown the
 * resolved value instead, which is what the owner actually sees.
 */
export function AccentSelectField({
  control,
  name,
  themeName,
  label = "رنگ اصلی منو",
  compact = false,
}: AppearanceFieldProps) {
  const theme = normalizeMenuTheme(useWatch({ control, name: themeName }));
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <div className="flex min-w-0 flex-col space-y-2">
          <span className="text-sm font-medium text-stone-700 dark:text-stone-300">
            {label}
          </span>
          <AccentPicker
            value={
              normalizeMenuAccent(field.value) ?? THEME_DEFAULT_ACCENT[theme]
            }
            isDefault={normalizeMenuAccent(field.value) === null}
            // The form stores the raw override: a reset is `undefined`, which
            // the save path turns into the backend's `auto` sentinel.
            onChange={(accent) => field.onChange(accent ?? undefined)}
            compact={compact}
            label={label}
          />
          {fieldState.error && (
            <p role="alert" className="text-red-500 text-sm">
              {fieldState.error.message}
            </p>
          )}
        </div>
      )}
    />
  );
}

/** {@link AccentSelectField} for the item-card style. */
export function CardStyleSelectField({
  control,
  name,
  themeName,
  label = "سبک نمایش آیتم‌ها",
  compact = false,
}: AppearanceFieldProps) {
  const theme = normalizeMenuTheme(useWatch({ control, name: themeName }));
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <div className="flex min-w-0 flex-col space-y-2">
          <span className="text-sm font-medium text-stone-700 dark:text-stone-300">
            {label}
          </span>
          <CardStylePicker
            value={
              normalizeMenuCardStyle(field.value) ??
              THEME_DEFAULT_CARD_STYLE[theme]
            }
            isDefault={normalizeMenuCardStyle(field.value) === null}
            onChange={(style) => field.onChange(style ?? undefined)}
            compact={compact}
          />
          {fieldState.error && (
            <p role="alert" className="text-red-500 text-sm">
              {fieldState.error.message}
            </p>
          )}
        </div>
      )}
    />
  );
}
