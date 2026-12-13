/**
 * Free-form CRM preferences are stored as JSON (`Customer.preferences`,
 * `POST /customer/update`). The dashboard edits them as text, so this module is
 * the one place that turns the textarea back into a value and the stored value
 * back into text. Pure on purpose: no React, no store, safe for vitest.
 */

export type PreferencesParse =
  | { ok: true; value: Record<string, unknown> | null }
  | { ok: false; message: string };

export const PREFERENCES_INVALID_JSON = "قالب JSON معتبر نیست";
export const PREFERENCES_NOT_OBJECT =
  "تنظیمات باید یک شیء کلید-مقدار (JSON object) باشد";

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Parse the preferences textarea.
 *
 * - empty / whitespace → `null` (the API stores SQL NULL, the same "cleared"
 *   state an explicit `null` update writes)
 * - `null` → `null`
 * - a JSON object → itself
 * - anything else (invalid JSON, an array, a scalar) → a Persian message
 */
export function parsePreferencesText(text: string): PreferencesParse {
  const trimmed = text.trim();
  if (!trimmed) return { ok: true, value: null };

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, message: PREFERENCES_INVALID_JSON };
  }

  if (parsed === null) return { ok: true, value: null };
  if (!isPlainObject(parsed)) {
    return { ok: false, message: PREFERENCES_NOT_OBJECT };
  }
  return { ok: true, value: parsed };
}

/**
 * The stored value as editable text: pretty-printed JSON, or "" when there is
 * nothing to edit. A non-object legacy value is not editable here and reads as
 * empty rather than as a lie.
 */
export function preferencesToText(preferences: unknown): string {
  if (!isPlainObject(preferences)) return "";
  if (Object.keys(preferences).length === 0) return "";
  return JSON.stringify(preferences, null, 2);
}

/** Read-only chips for the profile card: one `{ key, value }` per entry. */
export function preferenceEntries(
  preferences: unknown,
): { key: string; value: string }[] {
  if (!isPlainObject(preferences)) return [];
  return Object.entries(preferences).map(([key, value]) => ({
    key,
    value:
      typeof value === "string"
        ? value
        : value === null || value === undefined
          ? "—"
          : JSON.stringify(value),
  }));
}
