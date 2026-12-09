/**
 * Order status machine (pure, no Nest dependencies so it is trivially
 * unit-testable).
 *
 * Lifecycle: pending → confirmed → preparing → ready → served → completed
 * `cancelled` is reachable from any non-final status by the owner, but by the
 * customer only from `pending` / `confirmed` (with the cancel token).
 * Physical deletion is forbidden — cancellation is a status + reason.
 */
export const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'preparing',
  'ready',
  'served',
  'completed',
  'cancelled',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_TYPES = ['dine_in', 'takeaway', 'delivery'] as const;

export type OrderType = (typeof ORDER_TYPES)[number];

export const ORDER_SOURCES = ['qr', 'owner', 'pos'] as const;

export type OrderSource = (typeof ORDER_SOURCES)[number];

/** Payment methods a cashier order locks at creation (#143, read by #141). */
export const ORDER_PAYMENT_METHODS = ['cash', 'card', 'credit'] as const;

export type OrderPaymentMethod = (typeof ORDER_PAYMENT_METHODS)[number];

export type OrderActor = 'owner' | 'customer';

const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['preparing', 'cancelled'],
  preparing: ['ready', 'cancelled'],
  ready: ['served', 'cancelled'],
  served: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

export function isOrderStatus(value: unknown): value is OrderStatus {
  return (
    typeof value === 'string' &&
    (ORDER_STATUSES as readonly string[]).includes(value)
  );
}

export function isFinalStatus(status: OrderStatus): boolean {
  return status === 'completed' || status === 'cancelled';
}

/** Raw machine check, actor-agnostic. */
export function isValidTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/**
 * Next statuses `actor` is allowed to move to from `status`.
 * Customers may only cancel from pending/confirmed (token-checked upstream).
 */
export function allowedNext(
  status: OrderStatus,
  actor: OrderActor,
): OrderStatus[] {
  const next = TRANSITIONS[status];
  if (actor === 'owner') return [...next];
  if (status === 'pending' || status === 'confirmed') return ['cancelled'];
  return [];
}
