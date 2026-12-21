import { unwrap, type ApiEnvelope } from "./api";
import {
  WORKING_HOURS_RANGE,
  type editUserValues,
  workingDaysOptions,
} from "@/schemas/user";

export interface AdminUserDetail {
  _id: string;
  name?: string;
  email?: string;
  phonenumber?: string;
  province?: string;
  city?: string;
  logo?: string;
  businessName?: string;
  businessType?: string;
  seatingCapacity?: number;
  workingDays?: string[];
  fullAddress?: string;
  location?: [number, number];
  instagramHandle?: string;
  telegramHandle?: string;
  menuLanguages?: string[];
  workingHours?: Record<string, string>;
  ordering_methods?: string[];
  payment_methods?: string[];
  established_date?: string;
  business_license_number?: string;
  tax_id?: string;
  role?: string;
  isActive?: boolean;
  currentPlan?: string;
  subscriptionStartDate?: string;
  subscriptionEndDate?: string;
}

/**
 * `GET /admin/user/:id` and `POST /admin/user/:id` both return the user inside
 * a `{ user }` wrapper, and the global envelope wraps that again. Unwrap the
 * envelope exactly once so the form receives the user itself, not `{ user }`.
 */
export function userDetailFromEnvelope(
  envelope: ApiEnvelope<{ user: AdminUserDetail }>,
): AdminUserDetail {
  return unwrap(envelope).user;
}

const WORKING_DAYS = new Set(workingDaysOptions.map((day) => day.value));

/**
 * Keeps only well-formed `HH:MM-HH:MM` ranges on real working days.
 *
 * `workingHours` used to be a free record, so a stored value can hold
 * `"9-18"` or a day key the backend no longer knows. The backend now rejects
 * both with a 400, and the edit form re-sends every field it loads — dropping
 * the bad entries here keeps a legacy value from failing an unrelated save.
 */
export function sanitizeWorkingHours(
  hours: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (!hours) return undefined;
  const clean: Record<string, string> = {};
  for (const [day, range] of Object.entries(hours)) {
    if (WORKING_DAYS.has(day) && WORKING_HOURS_RANGE.test(range)) {
      clean[day] = range;
    }
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

/** Splits a stored range for the two time inputs; legacy values become empty. */
export function splitWorkingHours(range: string | undefined): {
  start: string;
  end: string;
} {
  if (!range || !WORKING_HOURS_RANGE.test(range)) return { start: "", end: "" };
  const [start, end] = range.split("-");
  return { start, end };
}

/** Rebuilds the wire format; an incomplete range means the day is closed. */
export function joinWorkingHours(
  start: string,
  end: string,
): string | undefined {
  return start && end ? `${start}-${end}` : undefined;
}

export function valuesFromUser(data: AdminUserDetail): editUserValues {
  return {
    name: data.name || "",
    email: data.email || undefined,
    phonenumber: data.phonenumber || "",
    province: data.province || undefined,
    city: data.city || undefined,
    businessName: data.businessName || undefined,
    businessType: (data.businessType as editUserValues["businessType"]) || undefined,
    seatingCapacity: data.seatingCapacity || undefined,
    workingDays: (data.workingDays as editUserValues["workingDays"]) || undefined,
    fullAddress: data.fullAddress || undefined,
    location:
      Array.isArray(data.location) && data.location.length === 2
        ? data.location
        : undefined,
    instagramHandle: data.instagramHandle || undefined,
    telegramHandle: data.telegramHandle || undefined,
    menuLanguages: data.menuLanguages || ["fa"],
    ordering_methods: (data.ordering_methods as editUserValues["ordering_methods"]) || undefined,
    payment_methods: (data.payment_methods as editUserValues["payment_methods"]) || undefined,
    workingHours: sanitizeWorkingHours(data.workingHours),
    established_date: data.established_date || undefined,
    business_license_number: data.business_license_number || undefined,
    tax_id: data.tax_id || undefined,
    role: (data.role as "user" | "admin") || "user",
    isActive: data.isActive !== false,
    currentPlan: data.currentPlan || undefined,
    subscriptionStartDate: data.subscriptionStartDate || undefined,
    subscriptionEndDate: data.subscriptionEndDate || undefined,
  };
}

/**
 * The `POST /admin/user/:id` body for the edit form: the values as filled,
 * minus `role`/`isActive` when they still match the loaded user.
 *
 * `AdminService.updateUser` revokes every session whenever `role` is present
 * or `isActive` is false, and re-runs the blacklist/tenant restore whenever
 * `isActive` is true. Re-sending an unchanged value therefore logs the user
 * out for an unrelated edit such as a phone number (#358). Both the DTO and
 * the write treat an omitted field as "leave it alone".
 */
export function buildUserUpdateBody(
  original: AdminUserDetail,
  values: editUserValues,
): editUserValues {
  const payload: editUserValues = { ...values };
  const originalRole = (original.role as editUserValues["role"]) || "user";
  if (payload.role === originalRole) delete payload.role;
  if (payload.isActive === (original.isActive !== false))
    delete payload.isActive;
  return payload;
}
