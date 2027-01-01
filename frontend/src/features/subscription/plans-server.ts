import { resolveServerApiBase } from "@/libs/public-menu";
import type { PlanLimitsResponse, PlanResponse } from "@/store/subscription/subscriptionSlice";

/**
 * Server-side plan catalogue for `/pricing` (SSR for SEO + first paint).
 *
 * Same rules as the public blog client (`features/blog/server-api.ts`):
 * server-only fetch to the backend directly (`resolveServerApiBase()`),
 * `no-store`, `Accept-Language: fa`, never cookies/auth. The difference is
 * the failure contract: pricing must render even when the backend is down,
 * so every failure (network, non-200, malformed envelope) degrades to `[]`
 * and the client component falls back to its Redux fetch — a partial or
 * wrong catalogue in the HTML is worse than none.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || isFiniteNumber(value);
}

const PLAN_KEYS = ["free", "plus", "pro"] as const;

function isPlanLimits(value: unknown): value is PlanLimitsResponse {
  if (!isRecord(value)) return false;
  return (
    isNullableNumber(value.menus) &&
    isNullableNumber(value.categories) &&
    isNullableNumber(value.items) &&
    typeof value.orders === "boolean" &&
    typeof value.inventory === "boolean" &&
    typeof value.receipts === "boolean" &&
    typeof value.ai === "boolean" &&
    isNullableNumber(value.aiRequestsPerMonth) &&
    isNullableNumber(value.employees) &&
    isNullableNumber(value.cashRegisters) &&
    (value.loyalty === undefined || typeof value.loyalty === "boolean")
  );
}

function isPlan(value: unknown): value is PlanResponse {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.description === "string" &&
    typeof value.key === "string" &&
    (PLAN_KEYS as readonly string[]).includes(value.key) &&
    isFiniteNumber(value.price) &&
    isFiniteNumber(value.sortOrder) &&
    typeof value.isActive === "boolean" &&
    isPlanLimits(value.limits)
  );
}

/**
 * Parse a `GET /subscription/plans` envelope into a sorted catalogue.
 * All-or-nothing: one malformed entry invalidates the whole payload (`[]`),
 * so a half-broken backend response can never put wrong prices in the HTML.
 */
export function parsePlansEnvelope(body: unknown): PlanResponse[] {
  if (!isRecord(body) || !Array.isArray(body.data) || !body.data.every(isPlan)) {
    return [];
  }
  return [...(body.data as PlanResponse[])].sort((a, b) => a.sortOrder - b.sortOrder);
}

export async function fetchPlansServer(): Promise<PlanResponse[]> {
  try {
    const res = await fetch(`${resolveServerApiBase()}/subscription/plans`, {
      cache: "no-store",
      headers: { "Accept-Language": "fa" },
    });
    if (!res.ok) return [];
    return parsePlansEnvelope(await res.json());
  } catch {
    return [];
  }
}
