import { latinDigits, normalizeIranPhone } from "@/libs/phone";

/**
 * POS credit-payment customer lookup (`GET /order/customer-lookup`).
 *
 * The cashier only needs enough of a phone or name to find a prior customer
 * of this business; the endpoint is gated on `orders:write` and returns a
 * minimal `{ id, name, phone }` projection. These pure helpers normalize the
 * typed term, decide when a lookup is worth sending, and safely read the
 * response envelope. No I/O — safe for vitest.
 */

/** Shorter terms (e.g. a single digit) would match almost the whole CRM. */
export const CUSTOMER_LOOKUP_MIN_LENGTH = 3;
/** Mirrors the backend DTO's `@MaxLength(80)` so a long paste is clipped. */
export const CUSTOMER_LOOKUP_MAX_LENGTH = 80;
/** Debounce for the live phone-field search. */
export const CUSTOMER_LOOKUP_DEBOUNCE_MS = 350;

/** One prior customer as the suggestions list renders it. */
export interface CustomerLookupRow {
  id: string;
  name: string;
  phone: string;
}

/** Exact query params for the lookup route — no undeclared fields. */
export interface CustomerLookupQuery {
  search: string;
}

/** Digits plus common phone punctuation only; names keep their own characters. */
const PHONE_LIKE = /^[0-9+()\s-]+$/;

/**
 * Trim the typed term and fold Persian/Arabic-Indic digits to Latin, so
 * `۰۹۱۲...` and `0912...` search the same canonical customer phone. A
 * phone-like term (`+98 …`, `0098…`, `98912…`, `912…`, separators and
 * parentheses) is folded to canonical `09xxxxxxxxx`; partial numeric typing
 * keeps its digits, and names are left for the server's contains search.
 */
export function normalizeCustomerLookupSearch(raw: string): string {
  if (typeof raw !== "string") return "";
  const normalized = latinDigits(raw).trim();
  if (!normalized) return "";
  if (PHONE_LIKE.test(normalized)) return normalizeIranPhone(normalized);
  return normalized;
}

/**
 * The request query for a typed term, or `null` when the trimmed/normalized
 * term is shorter than the minimum. The term is clipped to the backend's
 * 80-character cap before it reaches the strict validation pipe.
 */
export function buildCustomerLookupQuery(
  raw: string,
): CustomerLookupQuery | null {
  const normalized = normalizeCustomerLookupSearch(raw);
  if (normalized.length < CUSTOMER_LOOKUP_MIN_LENGTH) return null;
  return { search: normalized.slice(0, CUSTOMER_LOOKUP_MAX_LENGTH) };
}

/**
 * Read the response envelope (`{ data: [...] }`) into safe suggestion rows.
 * Anything malformed — non-object rows, rows without a usable id or phone,
 * non-string fields — is dropped instead of crashing the POS form. Extra
 * server fields (notes, preferences, ...) are never carried into the UI.
 */
export function parseCustomerLookupResponse(
  payload: unknown,
): CustomerLookupRow[] {
  const data = (payload as { data?: unknown } | null | undefined)?.data;
  if (!Array.isArray(data)) return [];
  const rows: CustomerLookupRow[] = [];
  for (const raw of data) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const entry = raw as Record<string, unknown>;
    const id = typeof entry.id === "string" ? entry.id.trim() : "";
    const phone = typeof entry.phone === "string" ? entry.phone.trim() : "";
    if (!id || !phone) continue;
    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    rows.push({ id, name, phone });
  }
  return rows;
}
