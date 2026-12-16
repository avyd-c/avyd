/**
 * The capability vocabulary an employee can be granted (#257, slice A of
 * #200).
 *
 * A capability is an authorization scope, not an i18n key: the guard matches
 * it against the claim in the employee's access token and never translates it.
 * `position` stays a display string; these codes are what a route can require.
 *
 * The owner and the platform admin are never capability-limited (the guard
 * short-circuits them), so no code here applies to them.
 *
 * The separator is `:` rather than the `resource.action` dot form on purpose:
 * `i18n-catalog.spec.ts` treats every `'<namespace>.<key>'` literal in the
 * source as a message key, so `'inventory.read'` would demand a `read`
 * translation in `inventory.json`. A scope is not a message; keeping the dot
 * out of it keeps the catalogue honest without inventing fake translations.
 *
 * The column is a plain `String[]`, so this list is the only authority on what
 * a capability is: `normalizeEmployeeCapabilities` filters anything else out.
 */
export const EMPLOYEE_CAPABILITIES = [
  // order module: the cashier create/status routes and the order reads.
  'orders:read',
  'orders:write',
  // order debts: `GET /order/debt` and `POST /order/debt/settle`.
  'debts:read',
  'debts:write',
  // expense ledger reads and writes (#271).
  'expenses:read',
  'expenses:write',
  // inventory module reads and stock writes.
  'inventory:read',
  'inventory:write',
  // shift report/performance, cash-register report and the reports module.
  'reports:read',
  // media uploads.
  'media:write',
  // customer reads.
  'customers:read',
  // dining-room map: table and floor-section reads/writes (#277).
  'tables:read',
  'tables:write',
  // employee, cash-register and shift administration.
  'employees:manage',
  // the shift reads and the clock-in/clock-out writes.
  'shifts:read',
  'shifts:write',
  // the registers an employee is assigned to.
  'registers:read',
  // kitchen display (#203): the queue read and the preparing→ready move.
  // Deliberately NOT `orders:write`: a kitchen token must not reach the
  // order status/cancel/tender/payment routes.
  'kitchen:read',
  'kitchen:write',
] as const;

export type EmployeeCapability = (typeof EMPLOYEE_CAPABILITIES)[number];

/** Runtime narrowing for claims and for the free `String[]` column. */
export function isEmployeeCapability(
  value: unknown,
): value is EmployeeCapability {
  return (
    typeof value === 'string' &&
    (EMPLOYEE_CAPABILITIES as readonly string[]).includes(value)
  );
}

/**
 * Keeps only known codes. A row edited by hand (or a token minted before a
 * code was renamed) can never mint a scope the codebase does not know.
 */
export function normalizeEmployeeCapabilities(
  values: readonly unknown[] | null | undefined,
): EmployeeCapability[] {
  if (!Array.isArray(values)) return [];
  return values.filter(isEmployeeCapability);
}

/**
 * The required capabilities a grant does not cover. Empty means allowed;
 * a missing claim is an empty grant, so it covers nothing (default deny).
 */
export function missingCapabilities(
  granted: readonly unknown[] | null | undefined,
  required: readonly EmployeeCapability[],
): EmployeeCapability[] {
  const have = new Set(normalizeEmployeeCapabilities(granted));
  return required.filter((capability) => !have.has(capability));
}

/**
 * Order-insensitive equality for the audit trail: a reordered set is not a
 * change, a duplicate is.
 */
export function sameCapabilities(
  a: readonly string[],
  b: readonly string[],
): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return set.size === new Set(b).size && b.every((code) => set.has(code));
}
