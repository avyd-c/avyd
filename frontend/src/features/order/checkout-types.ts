import { ORDER_TYPES, type OrderTypeCode } from "./constants";

/**
 * The slice of the public menu's `business` block the checkout reads.
 * Structural on purpose so this module stays free of store imports.
 */
export interface CheckoutBusinessConfig {
  orderTypes?: string[] | null;
}

/**
 * Order types the checkout may offer for one business block.
 *
 * The backend already sends *effective* values, and an empty config means
 * permissive, so an absent block (an old cached menu, or a backend that has not
 * rolled the field out) and an empty list both fall back to every type. A
 * non-empty list is intersected with the canonical `ORDER_TYPES` in canonical
 * order: a type the owner disabled is never offered, and an unknown value can
 * never reach the enum.
 *
 * An empty result means the config disabled every type the checkout knows.
 * The caller renders no order form in that case (see `CheckoutClient`).
 */
export function checkoutTypesFor(
  business?: CheckoutBusinessConfig | null
): OrderTypeCode[] {
  const configured = business?.orderTypes;
  if (!configured || configured.length === 0) return [...ORDER_TYPES];
  return ORDER_TYPES.filter((type) => configured.includes(type));
}
