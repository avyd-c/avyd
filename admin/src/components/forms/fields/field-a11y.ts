/**
 * Pure id/ARIA composition for the shared form fields. The components own the
 * DOM; this file owns the stable ids and the `aria-invalid`/`aria-describedby`
 * decision so it can be tested without a DOM (admin tests are pure
 * helpers/stores only).
 */

/** Stable id of a field's error message element. */
export function fieldErrorId(controlId: string): string {
  return `${controlId}-error`;
}

/** `aria-describedby` value: every present id in order, or `undefined`. */
export function describedBy(
  ...ids: Array<string | false | null | undefined>
): string | undefined {
  const present = ids.filter((id): id is string => Boolean(id));
  return present.length > 0 ? present.join(" ") : undefined;
}

export interface FieldAriaOptions {
  /** DOM id of the control the error belongs to. */
  controlId: string;
  /** Whether the field currently has a validation error. */
  hasError: boolean;
  /** Optional hint element id, announced after the error. */
  hintId?: string;
}

export interface FieldAria {
  "aria-invalid"?: true;
  "aria-describedby"?: string;
}

/** ARIA attributes tying a control to its error (and hint) text. */
export function fieldAria({
  controlId,
  hasError,
  hintId,
}: FieldAriaOptions): FieldAria {
  return {
    "aria-invalid": hasError ? true : undefined,
    "aria-describedby": describedBy(
      hasError ? fieldErrorId(controlId) : undefined,
      hintId,
    ),
  };
}
