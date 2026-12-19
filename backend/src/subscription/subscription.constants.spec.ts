import {
  durationPrice,
  PENDING_SUBSCRIPTION_EXPIRY_MINUTES,
  pendingSubscriptionCutoff,
  SUBSCRIPTION_DURATION_MONTHS,
  SUBSCRIPTION_GRACE_DAYS,
} from './subscription.constants';

/**
 * The catalogue's money rules, pinned. The seeder, the purchase charge and the
 * renewal fallback all read `durationPrice`, so a drift here mis-prices every
 * plan at once.
 */
describe('SUBSCRIPTION_DURATION_MONTHS', () => {
  it('sells exactly the 1, 6 and 12 month terms', () => {
    expect(SUBSCRIPTION_DURATION_MONTHS).toEqual([1, 6, 12]);
  });
});

describe('SUBSCRIPTION_GRACE_DAYS', () => {
  it('keeps paid access for exactly three days after the end date', () => {
    // Renewal is manual: the owner needs a window to open the app and pay
    // before the plan falls back to رایگان.
    expect(SUBSCRIPTION_GRACE_DAYS).toBe(3);
  });
});

describe('pendingSubscriptionCutoff', () => {
  it('keeps an abandoned purchase for one hour before it is stale', () => {
    // The sweep and the upgrade-credit claimant share this window: a shorter
    // one would expire a payment still on the gateway, a longer one lets an
    // abandoned row keep the credit claimed.
    expect(PENDING_SUBSCRIPTION_EXPIRY_MINUTES).toBe(60);
  });

  it('is the run instant minus the window', () => {
    const now = new Date('2026-12-13T12:00:00.000Z');

    expect(pendingSubscriptionCutoff(now).toISOString()).toBe(
      '2026-12-13T11:00:00.000Z',
    );
  });
});

describe('durationPrice', () => {
  it('charges the plain monthly rate for a single month', () => {
    expect(durationPrice(450000, 1)).toBe(450000);
    expect(durationPrice(980000, 1)).toBe(980000);
  });

  it('takes 10% off a 6-month term', () => {
    // 450000 * 6 = 2700000; 2700000 * 0.9 = 2430000.
    expect(durationPrice(450000, 6)).toBe(2430000);
    // 980000 * 6 = 5880000; 5880000 * 0.9 = 5292000.
    expect(durationPrice(980000, 6)).toBe(5292000);
  });

  it('takes 20% off a 12-month term', () => {
    // 450000 * 12 = 5400000; 5400000 * 0.8 = 4320000.
    expect(durationPrice(450000, 12)).toBe(4320000);
    // 980000 * 12 = 11760000; 11760000 * 0.8 = 9408000.
    expect(durationPrice(980000, 12)).toBe(9408000);
  });

  it('keeps the retired 3-month term at the plain monthly rate for renewals', () => {
    // 3 months is no longer sold, but a historical row may still be renewed:
    // it must not be charged a discount the catalogue never advertised.
    expect(durationPrice(450000, 3)).toBe(1350000);
    expect(durationPrice(980000, 3)).toBe(2940000);
  });

  it('answers zero for a free plan at every term', () => {
    const free = SUBSCRIPTION_DURATION_MONTHS.map((months) =>
      durationPrice(0, months),
    );

    expect(free).toEqual([0, 0, 0]);
    // A 0-month term is no term at all; it must never carry a price.
    expect(durationPrice(450000, 0)).toBe(0);
  });

  it('rounds a discounted price to the nearest Toman', () => {
    // 12347 * 6 = 74082; * 0.9 = 66673.8 -> 66674 (up).
    expect(durationPrice(12347, 6)).toBe(66674);
    // 12347 * 12 = 148164; * 0.8 = 118531.2 -> 118531 (down).
    expect(durationPrice(12347, 12)).toBe(118531);
  });
});
