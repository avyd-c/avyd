"use client";
import { useEffect, useRef, useState } from "react";
import {
  Control,
  useFieldArray,
  useWatch,
  UseFormSetValue,
} from "react-hook-form";
import { Languages, Loader2, Sparkles } from "lucide-react";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { InputField } from "@/components/forms/fields/InputField";
import { cn } from "@/libs/utils";
import { formatNumber } from "@/libs/price";
import type { DsTone } from "@/libs/ds";
import {
  DEFAULT_MENU_LANGUAGE,
  languageLabel,
  translatableLanguages,
} from "@/features/menu/languages";
import type { MenuTranslateResult } from "@/features/menu/schemas";
import {
  translationEntryStatus,
  type TranslationStatusLabel,
} from "@/features/menu/editor-sections";
import ConfirmDialog from "@/components/ConfirmDialog";
import { translateMenuText } from "@/store/menu/action";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { notifyError } from "@/libs/toast";

/**
 * Mirror of `ItemTranslationDto`'s `@MaxLength` limits. The server trims the
 * text before the length check, so these are the numbers the counter counts
 * up to. They live here instead of being imported from
 * `features/menu/schemas.ts` so this component does not depend on that
 * module's wording.
 */
const NAME_MAX = 80;
const DESCRIPTION_MAX = 500;

type TranslatableField = "name" | "description";

interface TranslationsEditorProps {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  control: Control<any>;
  /** RHF field name holding `{ lang, name?, description? }[]`. */
  name: string;
  languages: string[];
  defaultLanguage: string;
  fields: ("name" | "description")[];
  nameLabel?: string;
  descriptionLabel?: string;
  /**
   * The owning form's `setValue`. Passing it turns the per-language
   * «ترجمه خودکار» button on; leaving it out (the menu and category forms) keeps
   * the editor to plain inputs. `control` alone cannot write a value — that is
   * why this is handed in rather than derived.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  setValue?: UseFormSetValue<any>;
  /**
   * The default-language text each field is translated from — the menu item's
   * own name and description, typed above the editor. The button is disabled
   * while the matching source is empty, because there is nothing to translate.
   */
  sourceName?: string;
  sourceDescription?: string;
}

type Entry = { lang: string; name?: string; description?: string };

/** "۱۲ از ۸۰" — Persian digits, red once the limit is reached. */
function CharCounter({
  value,
  max,
  className,
}: {
  value?: string;
  max: number;
  className?: string;
}) {
  const length = value?.length ?? 0;
  return (
    <p
      className={cn(
        "text-xs text-end",
        className,
        length >= max
          ? "text-red-600 dark:text-red-400"
          : "text-stone-500 dark:text-stone-400"
      )}
    >
      {formatNumber(length)} از {formatNumber(max)}
    </p>
  );
}

/**
 * Tone per `translationEntryStatus` label, preserving the old mapping:
 * complete is success, a name translated with nothing (left) to translate is
 * the neutral middle state, and anything still needing completion warns.
 */
const STATUS_TONES: Record<TranslationStatusLabel, DsTone> = {
  "تکمیل": "success",
  "نام ترجمه شده · بدون توضیح": "neutral",
  "نیاز به تکمیل": "warning",
};

/**
 * Per-language completion for the editor's bound fields, decided by
 * `translationEntryStatus` so the badge and that helper can never disagree
 * about what "done" means for a row.
 */
function entryStatus(
  entry: Entry | undefined,
  fields: ("name" | "description")[],
  sourceDescription?: string
): { tone: DsTone; label: TranslationStatusLabel } {
  const label = translationEntryStatus({
    name: entry?.name,
    description: entry?.description,
    sourceDescription,
    fields,
  });
  return { tone: STATUS_TONES[label], label };
}

/**
 * Per-language translation inputs for every language the menu has enabled.
 *
 * The listing is a pure function of the `languages` prop: the default language
 * comes first as a read-only row (the plain `name`/`description` inputs above
 * the editor *are* that language), then every other enabled language as an
 * editable card, in the user's own ordering from «زبان‌های منو».
 *
 * The bound array holds one row per editable language and nothing else, so it
 * can never hold a duplicate or a disabled language — `dedupeTranslations`
 * keeps the first row per language, and a second one would silently drop a
 * translation. Rows that stay empty are discarded server-side.
 */
export function TranslationsEditor({
  control,
  name,
  languages,
  defaultLanguage,
  fields,
  nameLabel = "نام",
  descriptionLabel = "توضیحات",
  setValue,
  sourceName,
  sourceDescription,
}: TranslationsEditorProps) {
  const dispatch = useAppDispatch();
  const translatePending = useAppSelector(
    (state) => state.menu.translatePending
  );
  // Which button is in flight, so only that one shows the spinner while the
  // shared `translatePending` keeps every other button disabled.
  const [busyKey, setBusyKey] = useState<string | null>(null);
  // A non-empty field is never overwritten by an auto-translation without
  // asking first: the captured request waits here until it is confirmed.
  const [pendingOverwrite, setPendingOverwrite] = useState<{
    lang: string;
    field: TranslatableField;
    source: string;
  } | null>(null);
  // The latest rows, so a late translation response can check which language
  // a row holds *now* instead of trusting the index captured at dispatch.
  const entriesRef = useRef<Entry[]>([]);

  const { fields: rows, append, remove } = useFieldArray({
    control,
    name,
  });
  const entries = rows as unknown as Entry[];
  // `fields` is a snapshot taken at the last array mutation — typing into a row
  // does not refresh it — so the counter reads the live value from `useWatch`.
  const watched = useWatch({ control, name }) as Entry[] | undefined;

  useEffect(() => {
    entriesRef.current = watched ?? entries;
  }, [watched, entries]);

  // Same fallback as `translatableLanguages`, which uses the menu default.
  const defaultLang = defaultLanguage || DEFAULT_MENU_LANGUAGE;
  // Deduped, order untouched: `languages` is the user's own ordering.
  const wanted = Array.from(
    new Set(translatableLanguages(languages, defaultLang))
  );
  const wantedKey = wanted.join(",");
  const rowKey = entries.map((row) => row.lang).join(",");

  useEffect(() => {
    const seen = new Set<string>();
    const stale: number[] = [];
    entries.forEach((row, index) => {
      // A language survives only as its first row: duplicates and languages
      // that are no longer enabled go. Reading `entries` once per pass (not
      // once per language, as before) is what stops a duplicate `wanted` code
      // from being appended twice.
      if (!wanted.includes(row.lang) || seen.has(row.lang)) stale.push(index);
      else seen.add(row.lang);
    });
    if (stale.length > 0) remove(stale);
    wanted
      .filter((lang) => !seen.has(lang))
      .forEach((lang) =>
        append({ lang, name: "", description: "" } as Entry, {
          // Repairing the array must not steal focus from whatever the user is
          // typing into, and must not jump the caret here on a form reset.
          shouldFocus: false,
        })
      );
    // The two signatures above are the whole trigger: they change exactly when
    // the array stops matching `wanted` — from the `remove`/`append` in this
    // pass, or from a `reset`/`setValue("translations")` somewhere else, which
    // the old language-only dep array never noticed. `entries`, `wanted`,
    // `append` and `remove` are left out on purpose: they are either stable or
    // a stale snapshot mid-pass, and listing them would re-run this on every
    // render and keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantedKey, rowKey]);

  if (wanted.length === 0) {
    return (
      <p className="text-xs text-stone-500 dark:text-stone-400 rounded-xl border border-dashed border-stone-300 dark:border-white/20 p-3">
        منو تک‌زبانه است. برای افزودن ترجمه، ابتدا زبان دیگری را در بخش
        «زبان‌های منو» فعال کنید.
      </p>
    );
  }

  // Languages are rendered in `wanted` order regardless of how the array is
  // ordered, so a row's inputs always stay on their own language.
  const indexByLang = new Map<string, number>();
  entries.forEach((row, index) => {
    if (!indexByLang.has(row.lang)) indexByLang.set(row.lang, index);
  });

  /**
   * Fill one translation field from the default-language source text.
   * `POST /menu/translate` is suggest-only: it writes into the form field
   * here and nowhere else. The language and field are captured at dispatch;
   * when the response lands, the target row is re-resolved by that language
   * from the latest rows, so a response that arrives after the rows changed
   * can never land in another language's draft.
   */
  const runAutoTranslate = async (
    lang: string,
    field: TranslatableField,
    source: string
  ): Promise<void> => {
    if (!setValue) return;

    setBusyKey(`${lang}:${field}`);
    try {
      const res = await dispatch(
        translateMenuText({ text: source, from: defaultLang, to: lang })
      ).unwrap();
      const translated = (res as { data?: MenuTranslateResult })?.data?.text;
      if (!translated) {
        // A 2xx with no `data` is a failure dressed as a success: report it
        // rather than leaving the owner staring at an unchanged field.
        notifyError("ترجمه‌ای برگردانده نشد");
        return;
      }
      const index = entriesRef.current.findIndex((row) => row.lang === lang);
      if (index === -1) return;
      setValue(`${name}.${index}.${field}`, translated, {
        shouldValidate: true,
        shouldDirty: true,
      });
    } catch (err) {
      notifyError(err, "ترجمه انجام نشد");
    } finally {
      setBusyKey(null);
    }
  };

  /**
   * The «ترجمه خودکار» click: an empty target field translates straight
   * away, a filled one waits behind the confirm dialog first.
   */
  const autoTranslate = (lang: string, field: TranslatableField): void => {
    const source = (field === "name" ? sourceName : sourceDescription)?.trim();
    const index = indexByLang.get(lang);
    if (!setValue || !source || index === undefined) return;

    const current = (
      watched?.[index]?.[field] ??
      entriesRef.current[index]?.[field] ??
      ""
    ).trim();
    if (current) {
      setPendingOverwrite({ lang, field, source });
      return;
    }
    void runAutoTranslate(lang, field, source);
  };

  /** The «ترجمه خودکار» button for one field of one language. */
  const renderAutoTranslate = (lang: string, field: TranslatableField) => {
    // No `setValue` → the owning form does not offer auto-translation.
    if (!setValue) return null;
    const source = (field === "name" ? sourceName : sourceDescription)?.trim();
    const busy = busyKey === `${lang}:${field}`;
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => autoTranslate(lang, field)}
        disabled={translatePending || !source}
        aria-label={`ترجمه خودکار ${field === "name" ? nameLabel : descriptionLabel} به ${languageLabel(lang)}`}
        title={`متن ${languageLabel(defaultLang)} را ترجمه می‌کند و اینجا می‌گذارد؛ بعداً می‌توانید ویرایشش کنید`}
        className="gap-1 shrink-0"
      >
        {busy ? (
          <Loader2 size={12} className="animate-spin motion-reduce:animate-none" />
        ) : (
          <Sparkles size={12} />
        )}
        {busy ? "در حال ترجمه..." : "ترجمه خودکار"}
      </Button>
    );
  };

  return (
    <>
    <Card className="space-y-3">
      <p className="text-sm font-medium text-stone-700 dark:text-stone-300 flex items-center gap-2">
        <Languages
          size={16}
          className="text-ember-600 dark:text-ember-200"
        />
        ترجمه‌ها
      </p>
      <p className="text-xs text-stone-500 dark:text-stone-400">
        ردیف‌هایی که خالی بمانند ذخیره نمی‌شوند.
      </p>
      {setValue && (
        <p className="text-xs text-stone-500 dark:text-stone-400">
          با «ترجمه خودکار» می‌توانید متن {languageLabel(defaultLang)} را ترجمه
          کنید و بعداً اصلاحش کنید.
        </p>
      )}

      {/* The default language: listed for completeness, but never a row of its
          own — the inputs above are it, and a row here would duplicate that
          value, of which `dedupeTranslations` would keep only one. */}
      <div className="space-y-1 rounded-xl border border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-white/5 p-3">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
            {languageLabel(defaultLang)}
          </p>
          <Badge tone="neutral">پیش‌فرض</Badge>
        </div>
        <p className="text-xs text-stone-500 dark:text-stone-400">
          نام و توضیحاتی که در بالای فرم وارد می‌کنید، مقدار این زبان هستند؛ برای
          آن زبان ردیف جداگانه‌ای وجود ندارد.
        </p>
      </div>

      {wanted.map((lang) => {
        const index = indexByLang.get(lang);
        // The row is appended right after the first pass; until then there is
        // no index to bind an input to.
        if (index === undefined) return null;
        const status = entryStatus(
          watched?.[index] ?? entries[index],
          fields,
          sourceDescription
        );
        return (
          <div
            key={rows[index].id}
            className="space-y-2 rounded-xl border border-stone-200 dark:border-white/10 bg-stone-50 dark:bg-white/5 p-3"
          >
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
                {languageLabel(lang)}
              </p>
              <Badge tone={status.tone}>{status.label}</Badge>
            </div>
            {fields.includes("name") && (
              <>
                <InputField
                  control={control}
                  name={`${name}.${index}.name`}
                  label={nameLabel}
                  placeholder={`${nameLabel} (${languageLabel(lang)})`}
                />
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <CharCounter
                    value={watched?.[index]?.name}
                    max={NAME_MAX}
                    className="shrink-0"
                  />
                  {renderAutoTranslate(lang, "name")}
                </div>
              </>
            )}
            {fields.includes("description") && (
              <>
                <InputField
                  control={control}
                  name={`${name}.${index}.description`}
                  label={descriptionLabel}
                  placeholder={`${descriptionLabel} (${languageLabel(lang)})`}
                />
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <CharCounter
                    value={watched?.[index]?.description}
                    max={DESCRIPTION_MAX}
                    className="shrink-0"
                  />
                  {renderAutoTranslate(lang, "description")}
                </div>
              </>
            )}
          </div>
        );
      })}
    </Card>
    <ConfirmDialog
      isOpen={pendingOverwrite !== null}
      title="ترجمه خودکار"
      description="این متن جایگزین ترجمهٔ فعلی شود؟"
      confirmText="جایگزین کن"
      tone="default"
      onConfirm={() => {
        const pending = pendingOverwrite;
        setPendingOverwrite(null);
        if (pending) {
          void runAutoTranslate(pending.lang, pending.field, pending.source);
        }
      }}
      onCancel={() => setPendingOverwrite(null)}
    />
    </>
  );
}
