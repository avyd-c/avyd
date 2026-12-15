import { normalizeDigits } from "@/libs/price";

/**
 * Percent ↔ basis-point conversion for the tenant rates (#309/#312).
 *
 * The wire stores `serviceChargeRate` / `taxRate` as integer basis points
 * (10000 = 100%, 1000 = 10%), the profile form shows a percent. PURE BY
 * DESIGN: no React, no Redux - the schema refines with `parsePercentInput`,
 * the form converts on submit and on reset, and the spec pins both directions.
 */

/** 10000 basis points = 100%; the unit of the two stored rates. */
export const RATE_BASIS_POINTS = 10_000;

/** The percent control's upper bound (100%). */
export const MAX_RATE_PERCENT = 100;

/**
 * What the percent control holds:
 * - `undefined` for blank or absent - the control is omitted from the
 *   multipart body, so the stored rate survives (never sent as "" - the
 *   backend would coerce it to 0 and clear the rate);
 * - `null` for anything that is not a number in `0..100`;
 * - the number otherwise.
 *
 * Persian and Arabic-Indic digits are read like Latin ones.
 */
export function parsePercentInput(
  value: string | number | null | undefined
): number | undefined | null {
  if (value === null || value === undefined) return undefined;
  const raw = String(value).trim();
  if (raw === "") return undefined;
  const text = normalizeDigits(raw);
  if (text === "") return null;
  const n = Number(text);
  return Number.isFinite(n) && n >= 0 && n <= MAX_RATE_PERCENT ? n : null;
}

/**
 * Form percent → basis points for the wire, rounded to the nearest point.
 * Blank or invalid is `undefined` (omitted): the schema already refuses an
 * invalid value before submit, so this is the belt, not the gate.
 */
export function percentToBasisPoints(
  value: string | number | null | undefined
): number | undefined {
  const percent = parsePercentInput(value);
  return percent === undefined || percent === null
    ? undefined
    : Math.round(percent * 100);
}

/** Stored basis points → the percent text the form shows. */
export function basisPointsToPercent(
  value: number | null | undefined
): string | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const clamped = Math.min(Math.max(Math.round(value), 0), RATE_BASIS_POINTS);
  return String(clamped / 100);
}
