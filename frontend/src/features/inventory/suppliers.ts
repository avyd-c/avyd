import type { DsTone } from "@/libs/ds";

/**
 * Supplier directory helpers (#204). Pure: no JSX, no I/O, no store import, so
 * vitest runs them in Node. The wire type lives here and the store slice
 * imports it (store depends on features, never the reverse).
 */

/** One supplier on the wire (`GET /supplier`). */
export interface SupplierType {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export const SUPPLIER_NAME_MAX = 120;

/** Badge tone for the active flag: green when active, muted when archived. */
export function supplierTone(isActive: boolean): DsTone {
  return isActive ? "success" : "neutral";
}

export function supplierStatusLabel(isActive: boolean): string {
  return isActive ? "فعال" : "غیرفعال";
}

/**
 * One contact string for a table cell: the phone first (the owner calls the
 * supplier), then the email, then a dash. Never an empty cell.
 */
export function supplierContact(
  supplier: Pick<SupplierType, "phone" | "email">
): string {
  const phone = supplier.phone?.trim();
  if (phone) return phone;
  const email = supplier.email?.trim();
  return email || "—";
}

export interface SupplierListParams {
  search?: string;
  isActive?: boolean;
  page?: number;
  limit?: number;
}

/**
 * `GET /supplier` query, exact DTO: an empty search is omitted (the backend
 * trims anyway), and an unset active filter is omitted rather than sent as
 * `false`, which would hide every archived supplier by accident.
 */
export function supplierListParams(input: {
  search?: string;
  isActive?: boolean;
  page?: number;
  limit?: number;
}): SupplierListParams {
  const search = input.search?.trim();
  return {
    search: search || undefined,
    isActive: input.isActive,
    page: input.page,
    limit: input.limit,
  };
}

/** The one form shape for create and edit; `isActive` only matters on edit. */
export interface SupplierFormValues {
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  isActive: boolean;
}

export function supplierFormDefaults(
  supplier?: SupplierType | null
): SupplierFormValues {
  return {
    name: supplier?.name ?? "",
    phone: supplier?.phone ?? "",
    email: supplier?.email ?? "",
    address: supplier?.address ?? "",
    notes: supplier?.notes ?? "",
    isActive: supplier?.isActive ?? true,
  };
}

export interface CreateSupplierBody {
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
}

export interface UpdateSupplierBody {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  address: string;
  notes: string;
  isActive: boolean;
}

/**
 * Exact `POST /supplier/create` body: the name is required and trimmed, and
 * every empty optional field is omitted. Sending `email: ""` would fail
 * `@IsEmail`, so empties never enter the body.
 */
export function toCreateSupplierBody(values: SupplierFormValues): CreateSupplierBody {
  const body: CreateSupplierBody = { name: values.name.trim() };
  const phone = values.phone.trim();
  const email = values.email.trim();
  const address = values.address.trim();
  const notes = values.notes.trim();
  if (phone) body.phone = phone;
  if (email) body.email = email;
  if (address) body.address = address;
  if (notes) body.notes = notes;
  return body;
}

/**
 * Exact `POST /supplier/update` body. Unlike create, an empty email is sent as
 * `null` on purpose: the DTO documents `null` as the way to clear a stored
 * address, while `""` would fail `@IsEmail`. Other fields are sent as trimmed
 * strings so the form fully replaces what it shows.
 */
export function toUpdateSupplierBody(
  id: string,
  values: SupplierFormValues
): UpdateSupplierBody {
  const email = values.email.trim();
  return {
    id,
    name: values.name.trim(),
    phone: values.phone.trim(),
    email: email || null,
    address: values.address.trim(),
    notes: values.notes.trim(),
    isActive: values.isActive,
  };
}
