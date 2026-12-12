import { describe, expect, it } from "vitest";
import {
  DAY_MS,
  GRACE_DAYS,
  calculateUpgradeCredit,
  estimateUpgrade,
  hasSubscriptionAccess,
  planRelation,
  purchaseOutcome,
  subscriptionPhase,
} from "./upgrade-estimate";

/**
 * The lifecycle + prorated estimate, pinned. The credit cases mirror
 * `backend/src/subscription/upgrade-credit.spec.ts` so a drift between the two
 * formulas is a red test on this side too.
 */
const start = new Date("2026-01-01T00:00:00.000Z");
const end = new Date("2026-01-31T00:00:00.000Z"); // 30 days
const paid = 300000;

function creditAt(nowIso: string, pricePaid = paid): number {
  return calculateUpgradeCredit({
    pricePaid,
    startDate: start,
    endDate: end,
    now: new Date(nowIso),
  });
}

const term = {
  startDate: start.toISOString(),
  endDate: end.toISOString(),
  pricePaid: paid,
};

describe("subscriptionPhase", () => {
  it("is none without an end date or with an unreadable one", () => {
    expect(subscriptionPhase(null)).toBe("none");
    expect(subscriptionPhase(undefined)).toBe("none");
    expect(subscriptionPhase("not-a-date")).toBe("none");
  });

  it("is active until the end date", () => {
    expect(subscriptionPhase(end, new Date("2026-01-15T00:00:00.000Z"))).toBe(
      "active"
    );
  });

  it("is grace for exactly the 3 days after the end date", () => {
    expect(subscriptionPhase(end, new Date("2026-01-31T00:00:00.000Z"))).toBe(
      "grace"
    );
    expect(subscriptionPhase(end, new Date("2026-02-02T23:59:59.000Z"))).toBe(
      "grace"
    );
    expect(
      subscriptionPhase(end, new Date(end.getTime() + GRACE_DAYS * DAY_MS))
    ).toBe("grace");
  });

  it("is expired once the grace window is over", () => {
    expect(
      subscriptionPhase(end, new Date(end.getTime() + GRACE_DAYS * DAY_MS + 1))
    ).toBe("expired");
  });

  it("keeps access in active and grace only", () => {
    expect(hasSubscriptionAccess("active")).toBe(true);
    expect(hasSubscriptionAccess("grace")).toBe(true);
    expect(hasSubscriptionAccess("expired")).toBe(false);
    expect(hasSubscriptionAccess("none")).toBe(false);
  });
});

describe("calculateUpgradeCredit", () => {
  it("credits the whole price at the start of the term", () => {
    expect(creditAt("2026-01-01T00:00:00.000Z")).toBe(300000);
  });

  it("never credits one Toman more than a small price paid, at the exact start", () => {
    // 1000 at now == startDate: float error would ceil to 1001 without the clamp.
    expect(creditAt("2026-01-01T00:00:00.000Z", 1000)).toBe(1000);
  });

  it("credits the exact daily rate at the exact middle of the term", () => {
    expect(creditAt("2026-01-16T00:00:00.000Z")).toBe(150000);
  });

  it("rounds UP, so a partial day is never lost to the owner", () => {
    // 100000 over 30 days = 3333.33/day; 10 days = 33333.33 -> 33334.
    expect(creditAt("2026-01-21T00:00:00.000Z", 100000)).toBe(33334);
  });

  it("credits nothing once the term has ended", () => {
    expect(creditAt("2026-01-31T00:00:00.000Z")).toBe(0);
    expect(creditAt("2026-02-01T00:00:00.000Z")).toBe(0);
  });

  it("credits nothing during the grace window: access is kept, value is not", () => {
    expect(creditAt("2026-02-02T00:00:00.000Z")).toBe(0);
  });

  it("never credits more than was paid, even if now is before the term", () => {
    expect(creditAt("2025-12-25T00:00:00.000Z")).toBe(300000);
  });

  it("answers zero for a degenerate period or a free term", () => {
    expect(
      calculateUpgradeCredit({
        pricePaid: paid,
        startDate: end,
        endDate: end,
        now: start,
      })
    ).toBe(0);
    expect(creditAt("2026-01-16T00:00:00.000Z", 0)).toBe(0);
  });

  it("uses the real length of the period, not a nominal month", () => {
    // February is 28 days: 280000/28 per day, 14 days left.
    expect(
      calculateUpgradeCredit({
        pricePaid: 280000,
        startDate: new Date("2026-02-01T00:00:00.000Z"),
        endDate: new Date("2026-03-01T00:00:00.000Z"),
        now: new Date("2026-02-15T00:00:00.000Z"),
      })
    ).toBe(140000);
  });

  it("measures days in milliseconds, so a partial day still credits", () => {
    expect(
      calculateUpgradeCredit({
        pricePaid: 300000,
        startDate: start,
        endDate: end,
        now: new Date(end.getTime() - DAY_MS / 2),
      })
    ).toBe(5000);
  });
});

describe("estimateUpgrade", () => {
  const now = new Date("2026-01-16T00:00:00.000Z"); // 15 of 30 days left

  it("charges the full price when there is no subscription", () => {
    for (const subscription of [null, undefined]) {
      expect(
        estimateUpgrade({ basePrice: 500000, subscription, now })
      ).toEqual({ phase: "none", credit: 0, payable: 500000 });
    }
  });

  it("subtracts the prorated credit for an active term", () => {
    // 150000 credit against a 500000 upgrade.
    expect(estimateUpgrade({ basePrice: 500000, subscription: term, now })).toEqual({
      phase: "active",
      credit: 150000,
      payable: 350000,
    });
  });

  it("charges in full during the grace window", () => {
    const graceNow = new Date("2026-02-01T00:00:00.000Z");
    expect(
      estimateUpgrade({ basePrice: 500000, subscription: term, now: graceNow })
    ).toEqual({ phase: "grace", credit: 0, payable: 500000 });
  });

  it("charges in full once expired", () => {
    const expiredNow = new Date("2026-02-05T00:00:00.000Z");
    expect(
      estimateUpgrade({ basePrice: 500000, subscription: term, now: expiredNow })
    ).toEqual({ phase: "expired", credit: 0, payable: 500000 });
  });

  it("floors the payable at zero when the credit is larger than the price", () => {
    // A full unused month of the 300000 plan against a 200000 upgrade.
    const full = estimateUpgrade({
      basePrice: 200000,
      subscription: term,
      now: start,
    });
    expect(full.credit).toBe(300000);
    expect(full.payable).toBe(0);
  });

  it("ignores unreadable dates instead of producing NaN", () => {
    expect(
      estimateUpgrade({
        basePrice: 500000,
        subscription: {
          startDate: "not-a-date",
          endDate: "not-a-date",
          pricePaid: 300000,
        },
        now,
      })
    ).toEqual({ phase: "none", credit: 0, payable: 500000 });
  });
});

describe("planRelation", () => {
  it("ranks by sortOrder, the backend's only ranking", () => {
    expect(planRelation(2, 1)).toBe("upgrade");
    expect(planRelation(2, 2)).toBe("current");
    expect(planRelation(1, 2)).toBe("downgrade");
  });

  it("treats an unknown current plan as an upgrade, never a downgrade", () => {
    expect(planRelation(1, null)).toBe("upgrade");
    expect(planRelation(1, undefined)).toBe("upgrade");
  });
});

describe("purchaseOutcome", () => {
  it("redirects to a real payment URL", () => {
    expect(
      purchaseOutcome({ amount: 350000, paymentUrl: "https://gateway/1" })
    ).toEqual({ action: "redirect", url: "https://gateway/1" });
  });

  it("treats a fully credited purchase as activated, not as a broken link", () => {
    expect(purchaseOutcome({ amount: 0, paymentUrl: "" })).toEqual({
      action: "activated",
    });
  });

  it("reports a missing link for a positive amount or no result", () => {
    expect(purchaseOutcome({ amount: 1000, paymentUrl: "" })).toEqual({
      action: "missing-link",
    });
    expect(purchaseOutcome(null)).toEqual({ action: "missing-link" });
  });
});
