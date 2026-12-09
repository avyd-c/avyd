/**
 * Response shapes for the subscription purchase flow (Zarinpal sandbox).
 *
 * Interfaces, not classes: nothing here is instantiated or validated — they
 * describe what the repository/service maps onto before the controller hands it
 * to `ResponseInterceptor`.
 */

import { PlanKey } from './plan-response';

export interface PaymentResponse {
  authority: string;
  /** Toman. */
  amount: number;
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
