/**
 * At most one subscription purchase may be in flight at a time.
 *
 * `InFlightPlan` is the plan id of the running purchase, or `null` when
 * nothing is in flight. The pricing page keeps it in state (for the button
 * attributes) and in a ref (read synchronously inside `handleBuy`, so a
 * second click fired before React re-renders still cannot dispatch a second
 * purchase). Both are cleared in `finally`, so an error re-enables the
 * buttons.
 */
export type InFlightPlan = string | null;

/** May `handleBuy` dispatch another purchase? */
export function canStartPurchase(inFlight: InFlightPlan): boolean {
  return inFlight === null;
}

/** The two decisions every paid plan's buy button needs. */
export interface BuyButtonState {
  /** Every buy button is disabled while any purchase is in flight. */
  disabled: boolean;
  /** The pending label belongs to the clicked plan only. */
  pending: boolean;
}

export function buyButtonState(
  inFlight: InFlightPlan,
  planId: string
): BuyButtonState {
  return {
    disabled: inFlight !== null,
    pending: inFlight === planId,
  };
}
