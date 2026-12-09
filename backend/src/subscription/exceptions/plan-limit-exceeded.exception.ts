import { ForbiddenException } from '@nestjs/common';
import type { PlanKey } from '../dto/plan-response';

/**
 * The owner hit a plan ceiling — a zero allowance or an exhausted counter — or
 * asked for a capability the plan does not include.
 *
 * Carries the cheapest upgrade that would unlock the request (`null` on the
 * top plan) so the client can name the way out without another round-trip.
 * The global `AllExceptionsFilter` reads the typed field and answers 403 with
 * `requiredPlan` beside the envelope, instead of collapsing it the way it
 * collapses every other `HttpException` response into a bare message.
 */
export class PlanLimitExceededException extends ForbiddenException {
  constructor(readonly requiredPlan: PlanKey | null) {
    super({
      message: 'subscription.plan_limit_exceeded',
      requiredPlan,
    });
  }
}
