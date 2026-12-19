"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Droplet,
  ExternalLink,
  Eye,
  LayoutGrid,
  Palette,
  type LucideIcon,
} from "lucide-react";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { updateMenu } from "@/store/menu/action";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { notifyError, notifySuccess } from "@/libs/toast";
import { getPublicMenuUrl } from "@/libs/menu-image";
import {
  menuAccentMeta,
  resolveMenuAppearance,
  appearanceAfterThemeChange,
} from "@/features/menu/appearance";
import type { MenuThemeId } from "@/features/menu/themes";
import {
  appearanceChanged,
  appearanceFromMenu,
  appearanceSummary,
  appearanceUpdatePayload,
  type AppearanceSelection,
} from "./appearance-state";
import { ThemeGallery } from "./ThemeGallery";
import { AccentPicker } from "./AccentPicker";
import { CardStylePicker } from "./CardStylePicker";
import { MenuAppearancePreview } from "./MenuAppearancePreview";

interface AppearanceStepProps {
  nextStep: () => void;
  prevStep: () => void;
  /**
   * Reports whether the step holds an appearance the owner changed but has not
   * saved yet, so the wizard's stepper and leave guard do not discard it
   * silently (the «ادامه» button is the only thing that persists it).
   */
  onDirtyChange?: (dirty: boolean) => void;
}

function StepSection({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Card padded={false} className="min-w-0 space-y-3 p-4 sm:p-5">
      <div className="flex min-w-0 items-start gap-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ember-100 text-ember-700 dark:bg-ember-500/15 dark:text-ember-100">
          <Icon size={16} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
            {title}
          </h3>
          <p className="mt-0.5 text-xs leading-5 text-stone-500 dark:text-stone-400">
            {description}
          </p>
        </div>
      </div>
      {children}
    </Card>
  );
}

/**
 * Step 2 of the creation wizard: theme, accent and item-card style with a live
 * preview. The menu already exists (step 1 created it), so «ادامه» persists the
 * appearance with `POST /menu/update` before moving on.
 */
export function AppearanceStep({
  nextStep,
  prevStep,
  onDirtyChange,
}: AppearanceStepProps) {
  const menu = useAppSelector((state) => state.menu.menu);
  const pending = useAppSelector((state) => state.menu.pending);
  const dispatch = useAppDispatch();
  // `pending` is React state: two clicks in one tick both read `false`. The
  // ref is the synchronous guard, and the mounted ref keeps a late request
  // from advancing a step the owner already left.
  const savingRef = useRef(false);
  const mountedRef = useRef(true);

  // The menu as it was loaded: the baseline the "did anything change?" check
  // and the dirty-free initial selection both read.
  const base = useMemo(() => appearanceFromMenu(menu), [menu]);
  const [selection, setSelection] = useState<AppearanceSelection>(() =>
    appearanceFromMenu(menu)
  );

  const resolved = resolveMenuAppearance(selection);
  const summary = appearanceSummary(selection);
  const changed = appearanceChanged(selection, base);
  const accentMeta = menuAccentMeta(resolved.accent);

  const previewCategory =
    menu?.categories.find((category) => category.items.length > 0) ??
    menu?.categories[0];

  const chooseTheme = (theme: MenuThemeId) =>
    setSelection((current) => appearanceAfterThemeChange(current, theme));

  // The stepper and the leave guard read this through the page: a changed but
  // unsaved selection must never disappear on a forward jump.
  useEffect(() => {
    onDirtyChange?.(changed);
  }, [changed, onDirtyChange]);
  // The step unmounts between navigations: the page-level flag must not stay
  // true after there is no step left holding the change.
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const save = async () => {
    if (!menu?.id || pending || savingRef.current) return;
    if (!changed) {
      nextStep();
      return;
    }
    savingRef.current = true;
    try {
      const res = await dispatch(
        updateMenu(appearanceUpdatePayload(menu.id, selection))
      ).unwrap();
      if (!mountedRef.current) return;
      notifySuccess(res.message, "ظاهر منو ذخیره شد");
      nextStep();
    } catch (err) {
      if (mountedRef.current) notifyError(err);
    } finally {
      savingRef.current = false;
    }
  };

  if (!menu) {
    return (
      <Card className="space-y-4 text-center">
        <p className="text-sm text-stone-500 dark:text-stone-400">
          منویی ساخته نشده است. از مرحله اول شروع کنید.
        </p>
        <Button
          type="button"
          onClick={prevStep}
          className="min-h-11 motion-reduce:transition-none"
        >
          بازگشت به شروع
        </Button>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-bold text-stone-900 dark:text-stone-100 md:text-2xl">
          ظاهر منو
        </h2>
        <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
          قالب، رنگ اصلی و سبک آیتم‌ها را انتخاب کنید؛ پیش‌نمایش بلافاصله
          به‌روز می‌شود.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
        <div className="min-w-0 space-y-4">
          <StepSection
            icon={Palette}
            title="قالب منو"
            description="حال‌وهوای کلی صفحه؛ رنگ‌های پیش‌فرض را هم تعیین می‌کند."
          >
            <ThemeGallery value={selection.theme} onChange={chooseTheme} />
          </StepSection>

          <StepSection
            icon={Droplet}
            title="رنگ اصلی"
            description="رنگ دکمه‌ها، قیمت‌ها و نشانه‌های منو."
          >
            <AccentPicker
              value={resolved.accent}
              isDefault={!resolved.accentOverridden}
              onChange={(accent) =>
                setSelection((current) => ({ ...current, accent }))
              }
            />
            <p className="text-xs leading-5 text-stone-500 dark:text-stone-400">
              {accentMeta.description}
              {!resolved.accentOverridden && (
                <span className="text-stone-400 dark:text-stone-500">
                  {" "}
                  (پیش‌فرض قالب)
                </span>
              )}
            </p>
          </StepSection>

          <StepSection
            icon={LayoutGrid}
            title="سبک آیتم‌ها"
            description="چیدمان هر آیتم در منوی مشتری."
          >
            <CardStylePicker
              value={resolved.cardStyle}
              isDefault={!resolved.cardStyleOverridden}
              onChange={(cardStyle) =>
                setSelection((current) => ({ ...current, cardStyle }))
              }
            />
          </StepSection>
        </div>

        <div className="min-w-0 space-y-3 lg:sticky lg:top-4 lg:self-start">
          <StepSection
            icon={Eye}
            title="پیش‌نمایش زنده"
            description="همان چیزی که مشتری می‌بیند."
          >
            <div className="flex min-w-0 flex-wrap gap-1.5 text-xs">
              {[summary.themeLabel, summary.accentLabel, summary.cardStyleLabel].map(
                (label) => (
                  <span
                    key={label}
                    className="max-w-full truncate rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-stone-700 dark:border-white/10 dark:bg-white/5 dark:text-stone-300"
                  >
                    {label}
                  </span>
                )
              )}
            </div>
            <MenuAppearancePreview
              theme={selection.theme}
              accent={selection.accent}
              cardStyle={selection.cardStyle}
              menuName={menu.name}
              categoryName={previewCategory?.name}
              items={previewCategory?.items.map((item) => ({
                name: item.name,
                price: item.price,
                description: item.description,
              }))}
            />
          </StepSection>
        </div>
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {menu.slug && (
            <Link
              href={getPublicMenuUrl(menu.slug)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 w-full items-center justify-center gap-1 rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-800 transition-all hover:border-ember-500 motion-reduce:transition-none dark:border-white/10 dark:bg-night-800 dark:text-stone-100 sm:w-auto"
            >
              مشاهده منوی عمومی
              <ExternalLink size={14} aria-hidden="true" />
            </Link>
          )}
          <Button
            type="button"
            onClick={() => void save()}
            disabled={pending || !menu.id}
            className="min-h-11 w-full motion-reduce:transition-none sm:w-auto"
          >
            {pending ? "لطفا صبر کنید..." : "ادامه"}
            <ArrowLeft size={16} className="ms-1" />
          </Button>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={prevStep}
          disabled={pending}
          className="min-h-11 w-full motion-reduce:transition-none sm:w-auto"
        >
          بازگشت
          <ArrowRight size={16} className="ms-1" />
        </Button>
      </div>
    </div>
  );
}
