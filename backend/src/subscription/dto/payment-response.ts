/**
 * Response shapes for the subscription purchase flow (Zarinpal sandbox).
 *
 * Interfaces, not classes: nothing here is instantiated or validated — they
 * describe what the repository/service maps onto before the controller hands it
 * to `ResponseInterceptor`.
 */

import { PlanKey } from './plan-response';

export interface PaymentResponse {
  /**
   * Gateway authority. Empty when nothing was charged (`amount === 0`): the
   * plan was activated directly and there is no payment page to open.
   */
  authority: string;
  /** Toman. `0` means the credit covered the price and no gateway was called. */
  amount: number;
  /** Gateway redirect URL; empty when `amount` is `0`. */
  paymentUrl: string;
}

export interface VerifyPaymentResponse {
  refId: string | number;
  authority: string;
  /** Toman. */
  amount: number;
  planKey: PlanKey;
  /** ISO-8601 UTC. */
  endDate: string;
}
