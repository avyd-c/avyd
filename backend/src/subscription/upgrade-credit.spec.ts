import { calculateUpgradeCredit, DAY_MS } from './upgrade-credit';

/**
 * The prorated upgrade credit, pinned.
 *
 * A 30-day term from 2026-01-01 at 300000 Toman is the reference: the daily
 * rate is exactly 10000, so every expected number below is readable by hand.
 */
const start = new Date('2026-01-01T00:00:00.000Z');
const end = new Date('2026-01-31T00:00:00.000Z'); // 30 days
const paid = 300000;

function creditAt(nowIso: string, pricePaid = paid): number {
  return calculateUpgradeCredit({
    pricePaid,
    startDate: start,
    endDate: end,
    now: new Date(nowIso),
  });
}

describe('calculateUpgradeCredit', () => {
  it('credits the whole price at the start of the term', () => {
    // The full month is still unused: rounding must not shave a Toman off.
    expect(creditAt('2026-01-01T00:00:00.000Z')).toBe(300000);
  });

  it('credits the exact daily rate at the exact middle of the term', () => {
    // 15 of 30 days left at 10000/day.
    expect(creditAt('2026-01-16T00:00:00.000Z')).toBe(150000);
  });

  it('rounds UP, so a partial day is never lost to the owner', () => {
    // 100000 over 30 days = 3333.33/day; 10 days = 33333.33 -> 33334.
    expect(creditAt('2026-01-21T00:00:00.000Z', 100000)).toBe(33334);
  });

  it('credits nothing once the term has ended', () => {
    expect(creditAt('2026-01-31T00:00:00.000Z')).toBe(0);
    expect(creditAt('2026-02-01T00:00:00.000Z')).toBe(0);
  });

  it('credits nothing during the grace window: access is kept, value is not', () => {
    // The plan still resolves for three days after the end date, but the paid
    // period is over, so an upgrade is charged in full.
    expect(creditAt('2026-02-02T00:00:00.000Z')).toBe(0);
  });

  it('never credits a Toman more than was paid, even at the start of the term', () => {
    // 1000/30*30 is 1000.0000000000001 in float, and ceil would answer 1001:
    // the clamp keeps the credit at exactly what the owner paid.
    expect(creditAt('2026-01-01T00:00:00.000Z', 1000)).toBe(1000);
  });

  it('never credits more than was paid, even if now is before the term', () => {
    expect(creditAt('2025-12-25T00:00:00.000Z')).toBe(300000);
  });

  it('answers zero for a degenerate period or a free term', () => {
    expect(
      calculateUpgradeCredit({
        pricePaid: paid,
        startDate: end,
        endDate: end,
        now: start,
      }),
    ).toBe(0);
    expect(creditAt('2026-01-16T00:00:00.000Z', 0)).toBe(0);
  });

  it('a credit larger than the new price leaves nothing payable', () => {
    // A full unused month of the 300000 plan against a 200000 upgrade: the
    // payable is floored at zero, never negative.
    const credit = creditAt('2026-01-01T00:00:00.000Z');
    expect(Math.max(0, 200000 - credit)).toBe(0);
  });

  it('uses the real length of the period, not a nominal month', () => {
    // February is 28 days: the daily rate is 280000/28, not /30.
    const credit = calculateUpgradeCredit({
      pricePaid: 280000,
      startDate: new Date('2026-02-01T00:00:00.000Z'),
      endDate: new Date('2026-03-01T00:00:00.000Z'),
      now: new Date('2026-02-15T00:00:00.000Z'), // 14 days left
    });
    expect(credit).toBe(140000);
  });

  it('measures days in milliseconds, so a partial day still credits', () => {
    const credit = calculateUpgradeCredit({
      pricePaid: 300000,
      startDate: start,
      endDate: end,
      now: new Date(end.getTime() - DAY_MS / 2), // half a day left
    });
    // 300000/30*0.5 = 5000.
    expect(credit).toBe(5000);
  });
});
