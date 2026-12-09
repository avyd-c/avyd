import { unwrap, type ApiEnvelope } from "./api";
import type { editUserValues } from "@/schemas/user";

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
 * `GET /admin/user/:id` returns the user inside a `{ user }` wrapper, and the
 * global envelope wraps that again. Unwrap the envelope exactly once so the
 * form receives the user itself, not `{ user }`.
 */
export function userDetailFromEnvelope(
  envelope: ApiEnvelope<{ user: AdminUserDetail }>,
): AdminUserDetail {
  return unwrap(envelope).user;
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
    workingHours: data.workingHours || undefined,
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
