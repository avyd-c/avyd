"use client";
import { Control, Controller } from "react-hook-form";
import {
  normalizeMenuTheme,
  type MenuThemeId,
} from "@/features/menu/themes";
import { ThemeGallery } from "@/components/menus/appearance/ThemeGallery";

interface ThemeSelectFieldProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  name: string;
  label?: string;
  /** Smaller tiles for the dense edit-page header form. */
  compact?: boolean;
}

/**
 * The theme picker as a react-hook-form field.
 *
 * The gallery itself lives in `components/menus/appearance/` so the creation
 * wizard's appearance step and this field render the same six themes from
 * `MENU_THEME_OPTIONS`; this wrapper only keeps the `control`/`name` API the
 * edit page already uses.
 */
export function ThemeSelectField({
  control,
  name,
  label = "قالب منو",
  compact = false,
}: ThemeSelectFieldProps) {
  return (
    <Controller
      name={name}
      control={control}
      render={({ field, fieldState }) => (
        <div className="flex min-w-0 flex-col space-y-2">
          {label && (
            <span className="text-sm font-medium text-stone-700 dark:text-stone-300">
              {label}
            </span>
          )}
          <ThemeGallery
            value={normalizeMenuTheme(field.value)}
            onChange={(theme: MenuThemeId) => field.onChange(theme)}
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
