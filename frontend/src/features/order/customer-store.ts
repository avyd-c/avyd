"use client";

/**
 * The customer's own name and phone, remembered on the device.
 *
 * Checkout asks for exactly one required field (`customerName`) and one
 * conditional one (the table number for a dine-in order). Everything else is
 * optional, so a returning customer's form should already be filled: this is
 * the same shape as the track token that `order-store.ts` keeps, stored
 * separately because it is about the *person*, not about an order.
 *
 * Nothing here is an account: it is a convenience on one browser, it is never
 * sent anywhere except as the checkout body, and clearing site data clears it.
 */
const CUSTOMER_KEY = "avyd:customer";

export interface StoredCustomer {
  name: string;
  phone: string;
}

const EMPTY: StoredCustomer = { name: "", phone: "" };

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Coerce a raw entry, returning `null` for anything that is not an object. */
function toStoredCustomer(value: unknown): StoredCustomer | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const raw = value as Record<string, unknown>;
  // Phone is deliberately not persisted (#582): storing it in plaintext
  // localStorage leaks it to any script on the origin or device holder.
  return { name: asString(raw.name), phone: "" };
}

/** The remembered customer, or an empty one (SSR, first visit, blocked storage). */
export function readCustomer(): StoredCustomer {
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = window.localStorage.getItem(CUSTOMER_KEY);
    if (!raw) return EMPTY;
    return toStoredCustomer(JSON.parse(raw)) ?? EMPTY;
  } catch {
    return EMPTY;
  }
}

/** Remember the customer for the next checkout on this browser. */
export function saveCustomer(customer: {
  name?: string;
  phone?: string;
}): void {
  if (typeof window === "undefined") return;
  const next = toStoredCustomer({
    name: asString(customer.name).trim(),
    phone: "",
  });
  // Nothing typed yet — keep whatever was there rather than erasing it.
  if (!next || (!next.name && !next.phone)) return;
  try {
    window.localStorage.setItem(CUSTOMER_KEY, JSON.stringify(next));
  } catch {
    // Storage full/blocked — the form still works, it just will not prefill.
  }
}