import type { OrderType } from "./orderSlice";

/**
 * A detail payload is only safe to render when it belongs to the order the
 * modal currently shows. Redux clears `current` on every request, but React can
 * render once with a new `orderId` before that effect has dispatched — this
 * guard is what keeps order A off the screen while order B is loading (#34).
 */
export function detailForId(
  order: OrderType | null,
  orderId: string | null
): OrderType | null {
  if (!orderId || !order || order.id !== orderId) return null;
  return order;
}
