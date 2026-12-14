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

/**
 * The order types a business accepts given its configured ordering methods
 * (#205). Only a method that names a type narrows the list; a business that
 * configured nothing, or only methods that are not order types (`qr`,
 * `online`), keeps every type available.
 */
export function resolveOrderTypes(
  orderingMethods: readonly string[],
): OrderType[] {
  const typed = ORDER_TYPES.filter((type) => orderingMethods.includes(type));
  return typed.length > 0 ? typed : [...ORDER_TYPES];
}

/**
 * Whether an order may use `paymentMethod` given the business's configured
 * payment methods (#205). Nothing configured accepts everything; `credit` is
 * a debt the ledger collects rather than a method the business opts into, so
 * it is always allowed.
 */
export function isOrderPaymentMethodAllowed(
  paymentMethod: string,
  paymentMethods: readonly string[],
): boolean {
  if (paymentMethods.length === 0) return true;
  if (paymentMethod === 'credit') return true;
  return paymentMethods.includes(paymentMethod);
}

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

/**
 * Every status an order can still leave: the exact complement of
 * `isFinalStatus`. Table occupancy reads this instead of restating the list, so
 * a cancelled or completed order releases its table automatically and a new
 * status can never silently keep a table occupied.
 */
export function activeOrderStatuses(): OrderStatus[] {
  return ORDER_STATUSES.filter((status) => !isFinalStatus(status));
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
