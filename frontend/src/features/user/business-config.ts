import { WORKING_HOURS_RANGE, workingDayValues } from "./schemas";

/**
 * Pure mappings between the stored business config and the profile form.
 *
 * PURE BY DESIGN: no React, no Redux. The DTO now rejects malformed values
 * (`workingHours[mon] = '9-18'`, an unknown ordering method), so a stored value
 * from before that validation must never reach the form and turn every save into
 * a 400. The form shows only what the wire would accept; the spec pins which
 * values survive.
 */

/** `HH:MM-HH:MM`, 24-hour; see `WORKING_HOURS_RANGE` in `./schemas`. */
export function isValidWorkingHoursRange(value: string): boolean {
  return WORKING_HOURS_RANGE.test(value.trim());
}

/**
 * Stored `workingHours` → form values, one per known day.
 *
 * Drops unknown day keys, non-strings and ranges the backend would reject;
 * trims what it keeps. A day that is absent stays absent (closed).
 */
export function workingHoursToForm(
  value?: Record<string, string> | null
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!value) return out;
  for (const day of workingDayValues) {
    const raw = value[day];
    const range = typeof raw === "string" ? raw.trim() : "";
    if (range && isValidWorkingHoursRange(range)) out[day] = range;
  }
  return out;
}

/**
 * Stored method list → form values, keeping only what the form's vocabulary can
 * render and submit.
 *
 * `undefined` (not `[]`) when nothing known survives: the multi-select shows
 * the same empty state either way, but an untouched save then omits the field
 * instead of clearing a stored value the owner never saw.
 */
export function methodsToForm<T extends string>(
  value?: string[] | null,
  allowed: readonly T[] = []
): T[] | undefined {
  if (!value) return undefined;
  const known = value.filter((item): item is T =>
    (allowed as readonly string[]).includes(item)
  );
  return known.length > 0 ? known : undefined;
}
