/**
 * The capability vocabulary an employee can be granted (#259, slice C of
 * #200), mirrored from `backend/src/employee/employee-capabilities.ts`.
 *
 * A capability is an authorization scope, not an i18n key: the
 * `CapabilitiesGuard` matches it against the claim in the employee's access
 * token and never translates it. The backend list is the authority; this
 * module only adds the Persian copy the picker renders and the pure mapping
 * helpers the staff forms use.
 *
 * The separator is `:` rather than the `resource.action` dot form on purpose:
 * the backend's i18n catalogue treats every `'<namespace>.<key>'` literal as a
 * message key, so a scope must not look like one.
 */

export const EMPLOYEE_CAPABILITIES = [
  // order module: the cashier create/status routes and the order reads.
  "orders:read",
  "orders:write",
  // order debts: reading the debt list and settling a debt.
  "debts:read",
  "debts:write",
  // expense ledger reads and writes (#271).
  "expenses:read",
  "expenses:write",
  // inventory module reads and stock writes.
  "inventory:read",
  "inventory:write",
  // shift report/performance, cash-register report and the reports module.
  "reports:read",
  // media uploads.
  "media:write",
  // customer reads.
  "customers:read",
  // dining-room map: table and floor-section reads/writes (#277).
  "tables:read",
  "tables:write",
  // employee, cash-register and shift administration.
  "employees:manage",
  // the shift reads and the clock-in/clock-out writes.
  "shifts:read",
  "shifts:write",
  // the registers an employee is assigned to.
  "registers:read",
  // kitchen display (#203): the queue read and the preparing→ready move.
  // Deliberately NOT `orders:write`: a kitchen token must not reach the
  // order status/cancel/tender/payment routes.
  "kitchen:read",
  "kitchen:write",
] as const;

export type EmployeeCapability = (typeof EMPLOYEE_CAPABILITIES)[number];

/** The resource each capability belongs to; the picker groups by this. */
export const CAPABILITY_RESOURCES = [
  "orders",
  "debts",
  "expenses",
  "inventory",
  "reports",
  "media",
  "customers",
  "tables",
  "employees",
  "shifts",
  "registers",
  "kitchen",
] as const;

export type CapabilityResource = (typeof CAPABILITY_RESOURCES)[number];

/** Persian heading for each resource group in the picker. */
export const RESOURCE_LABELS: Record<CapabilityResource, string> = {
  orders: "سفارش‌ها",
  debts: "بدهی مشتریان",
  expenses: "هزینه‌ها",
  inventory: "انبار",
  reports: "گزارش‌ها",
  media: "رسانه",
  customers: "مشتریان",
  tables: "میزها و سالن",
  employees: "کارمندان",
  shifts: "شیفت‌ها",
  registers: "صندوق‌ها",
  kitchen: "آشپزخانه",
};

export interface CapabilityMeta {
  code: EmployeeCapability;
  resource: CapabilityResource;
  /** Short Persian name shown next to the checkbox. */
  label: string;
  /** One-line Persian explanation of what the grant allows. */
  description: string;
}

/**
 * Every code with its Persian copy. The order matches
 * `EMPLOYEE_CAPABILITIES` so the picker reads like the backend vocabulary.
 */
export const CAPABILITY_META: readonly CapabilityMeta[] = [
  {
    code: "orders:read",
    resource: "orders",
    label: "مشاهده سفارش‌ها",
    description: "دیدن فهرست، جزئیات و وضعیت سفارش‌ها.",
  },
  {
    code: "orders:write",
    resource: "orders",
    label: "ثبت و تغییر سفارش",
    description: "ایجاد سفارش جدید و تغییر وضعیت سفارش‌ها.",
  },
  {
    code: "debts:read",
    resource: "debts",
    label: "مشاهده بدهی‌ها",
    description: "دیدن مانده بدهی مشتریان.",
  },
  {
    code: "debts:write",
    resource: "debts",
    label: "تسویه بدهی",
    description: "ثبت تسویه و پرداخت بدهی مشتریان.",
  },
  {
    code: "expenses:read",
    resource: "expenses",
    label: "مشاهده هزینه‌ها",
    description: "دیدن فهرست و جزئیات هزینه‌های ثبت‌شده.",
  },
  {
    code: "expenses:write",
    resource: "expenses",
    label: "ثبت هزینه",
    description: "افزودن و ویرایش هزینه‌ها در دفتر هزینه.",
  },
  {
    code: "inventory:read",
    resource: "inventory",
    label: "مشاهده انبار",
    description: "دیدن موجودی اقلام و گردش انبار.",
  },
  {
    code: "inventory:write",
    resource: "inventory",
    label: "تغییر موجودی انبار",
    description: "ثبت ورود، خروج و اصلاح موجودی اقلام.",
  },
  {
    code: "reports:read",
    resource: "reports",
    label: "مشاهده گزارش‌ها",
    description: "دیدن گزارش فروش، عملکرد شیفت و صندوق.",
  },
  {
    code: "media:write",
    resource: "media",
    label: "بارگذاری رسانه",
    description: "افزودن تصویر و فایل به کتابخانهٔ رسانه.",
  },
  {
    code: "customers:read",
    resource: "customers",
    label: "مشاهده مشتریان",
    description: "دیدن پروفایل و سابقهٔ مشتریان.",
  },
  {
    code: "tables:read",
    resource: "tables",
    label: "مشاهده میزها",
    description: "دیدن میزها و بخش‌های سالن.",
  },
  {
    code: "tables:write",
    resource: "tables",
    label: "تغییر میزها",
    description: "افزودن، جابه‌جایی و ویرایش میزها و بخش‌های سالن.",
  },
  {
    code: "employees:manage",
    resource: "employees",
    label: "مدیریت کارمندان",
    description: "افزودن، ویرایش و حذف کارمند و مدیریت صندوق‌ها.",
  },
  {
    code: "shifts:read",
    resource: "shifts",
    label: "مشاهده شیفت‌ها",
    description: "دیدن شیفت‌های باز و عملکرد کارمندان.",
  },
  {
    code: "shifts:write",
    resource: "shifts",
    label: "ثبت ورود و خروج شیفت",
    description: "شروع و پایان شیفت و ثبت شمارش صندوق.",
  },
  {
    code: "registers:read",
    resource: "registers",
    label: "مشاهده صندوق‌ها",
    description: "دیدن صندوق‌هایی که به کارمند سپرده شده‌اند.",
  },
  {
    code: "kitchen:read",
    resource: "kitchen",
    label: "مشاهده صفحه آشپزخانه",
    description: "دیدن صف سفارش‌ها و ایستگاه‌های آشپزخانه.",
  },
  {
    code: "kitchen:write",
    resource: "kitchen",
    label: "اعلام آمادگی سفارش",
    description: "تغییر وضعیت سفارش از در حال آماده‌سازی به آماده.",
  },
];

export interface CapabilityGroup {
  resource: CapabilityResource;
  /** Persian heading (`RESOURCE_LABELS[resource]`). */
  label: string;
  capabilities: CapabilityMeta[];
}

/**
 * Groups capabilities under their resource, preserving first-seen order.
 * Pure and parameterised so a caller (or a spec) can group a subset.
 */
export function groupCapabilitiesByResource(
  meta: readonly CapabilityMeta[] = CAPABILITY_META,
): CapabilityGroup[] {
  const groups: CapabilityGroup[] = [];
  const byResource = new Map<CapabilityResource, CapabilityGroup>();
  for (const capability of meta) {
    let group = byResource.get(capability.resource);
    if (!group) {
      group = {
        resource: capability.resource,
        label: RESOURCE_LABELS[capability.resource],
        capabilities: [],
      };
      byResource.set(capability.resource, group);
      groups.push(group);
    }
    group.capabilities.push(capability);
  }
  return groups;
}

/** The picker's groups: all 19 codes under their 12 resources. */
export const CAPABILITY_GROUPS: readonly CapabilityGroup[] =
  groupCapabilitiesByResource();

/** Checkbox state for the picker: one boolean per granted code. */
export type CapabilitySelection = Partial<Record<EmployeeCapability, boolean>>;

/** Runtime narrowing for untrusted server rows and form values. */
export function isEmployeeCapability(
  value: unknown,
): value is EmployeeCapability {
  return (
    typeof value === "string" &&
    (EMPLOYEE_CAPABILITIES as readonly string[]).includes(value)
  );
}

/** Keeps only known codes, mirroring the backend normaliser. */
export function normalizeCapabilities(
  values: readonly unknown[] | null | undefined,
): EmployeeCapability[] {
  if (!Array.isArray(values)) return [];
  return values.filter(isEmployeeCapability);
}

/** A saved grant → the picker's checkbox state. Unknown codes are dropped. */
export function capabilitiesToSelection(
  granted: readonly unknown[] | null | undefined,
): CapabilitySelection {
  const selection: CapabilitySelection = {};
  for (const code of normalizeCapabilities(granted)) selection[code] = true;
  return selection;
}

/**
 * Checkbox state → the request payload. Codes come out in vocabulary order
 * (not click order), so an unchanged grant is byte-identical between saves.
 */
export function selectionToCapabilities(
  selection: CapabilitySelection,
): EmployeeCapability[] {
  return EMPLOYEE_CAPABILITIES.filter((code) => selection[code] === true);
}

/**
 * Adds or removes one code, keeping the rest of the grant untouched. Goes
 * through the two mappings above so the result is always canonical
 * (vocabulary order, known codes only) and an unchanged grant is
 * byte-identical between saves.
 */
export function toggleCapability(
  granted: readonly unknown[] | null | undefined,
  code: EmployeeCapability,
): EmployeeCapability[] {
  const selection = capabilitiesToSelection(granted);
  selection[code] = selection[code] !== true;
  return selectionToCapabilities(selection);
}

/** The subset of the user row the capability helper needs. */
export interface CapabilityPrincipal {
  role?: string | null;
  permissions?: readonly unknown[] | null;
}

/**
 * Owner/admin sessions bypass every employee capability check on the backend
 * (`CapabilitiesGuard`). Anything else, including a missing role on a partial
 * store row, is treated as an employee grant so a missing field never widens
 * access (default deny).
 */
export function isOwnerRole(role: string | null | undefined): boolean {
  return role === "user" || role === "admin";
}

/**
 * Whether a principal holds one capability. Owners/admins always pass;
 * everyone else must carry the exact normalized capability in `permissions`.
 * A missing or malformed grant is no grant.
 */
export function hasCapability(
  role: string | null | undefined,
  permissions: readonly unknown[] | null | undefined,
  capability: EmployeeCapability,
): boolean {
  if (isOwnerRole(role)) return true;
  return normalizeCapabilities(permissions).includes(capability);
}

/** Convenience wrapper over `hasCapability` for a `state.user.user` row. */
export function canUseCapability(
  user: CapabilityPrincipal | null | undefined,
  capability: EmployeeCapability,
): boolean {
  return hasCapability(user?.role, user?.permissions, capability);
}
