import { describe, expect, it } from "vitest";
import {
  hasBusinessProfile,
  onboardingProgress,
  onboardingSteps,
  shouldShowOnboarding,
  type OnboardingInput,
} from "./steps";

/**
 * The rules the first-run checklist gets wrong silently: a loading read
 * painted as "not done", a failed read painted as "done", a QR step inferred
 * from a menu that merely exists, an order step shown on a plan that cannot
 * take orders, or the card surviving its own dismissal. Pure helpers only, no
 * DOM.
 */

const input = (overrides: Partial<OnboardingInput> = {}): OnboardingInput => ({
  businessName: null,
  qrSeen: false,
  menus: { count: 0, state: "ready", firstMenuId: null },
  orders: { count: 0, state: "ready", gate: "blocked" },
  ...overrides,
});

const step = (steps: ReturnType<typeof onboardingSteps>, id: string) =>
  steps.find((entry) => entry.id === id);

describe("hasBusinessProfile", () => {
  it("accepts only a saved, non-blank business name", () => {
    expect(hasBusinessProfile("کافه رز")).toBe(true);
    expect(hasBusinessProfile("  کافه رز  ")).toBe(true);
  });

  it("rejects absent and whitespace-only names", () => {
    expect(hasBusinessProfile(null)).toBe(false);
    expect(hasBusinessProfile(undefined)).toBe(false);
    expect(hasBusinessProfile("")).toBe(false);
    expect(hasBusinessProfile("   ")).toBe(false);
  });
});

describe("onboardingSteps", () => {
  it("marks every base step missing on a brand-new account", () => {
    const steps = onboardingSteps(input());

    expect(steps.map((entry) => entry.id)).toEqual(["business", "menu", "qr"]);
    expect(steps.every((entry) => entry.state === "todo")).toBe(true);
  });

  it("marks a step done only from real state", () => {
    const steps = onboardingSteps(
      input({
        businessName: "کافه رز",
        menus: { count: 2, state: "ready", firstMenuId: "m1" },
      })
    );

    expect(step(steps, "business")?.state).toBe("done");
    expect(step(steps, "menu")?.state).toBe("done");
    // A menu exists, but nobody has opened its QR page yet.
    expect(step(steps, "qr")?.state).toBe("todo");
  });

  it("keeps the QR step independent from the menu count", () => {
    const menuOnly = onboardingSteps(
      input({ menus: { count: 5, state: "ready", firstMenuId: "m1" } })
    );
    const qrSeenOnly = onboardingSteps(input({ qrSeen: true }));

    expect(step(menuOnly, "qr")?.state).toBe("todo");
    expect(step(qrSeenOnly, "qr")?.state).toBe("done");
  });

  it("keeps a loading read loading instead of flashing not-done", () => {
    const steps = onboardingSteps(
      input({
        menus: { count: 0, state: "loading" },
        orders: { count: 0, state: "loading", gate: "allowed" },
      })
    );

    expect(step(steps, "menu")?.state).toBe("loading");
    // QR does not wait on the menu read: its own flag is already known.
    expect(step(steps, "qr")?.state).toBe("todo");
    expect(step(steps, "order")?.state).toBe("loading");
  });

  it("never turns a failed read into completion", () => {
    const steps = onboardingSteps(
      input({
        menus: { count: 0, state: "error" },
        orders: { count: 0, state: "error", gate: "allowed" },
      })
    );

    expect(step(steps, "menu")?.state).toBe("todo");
    expect(step(steps, "qr")?.state).toBe("todo");
    expect(step(steps, "order")?.state).toBe("todo");
  });

  it("shows the order step only when the plan allows orders", () => {
    const ids = (gate: OnboardingInput["orders"]["gate"]) =>
      onboardingSteps(input({ orders: { count: 0, state: "ready", gate } }))
        .map((entry) => entry.id);

    expect(ids("unknown")).not.toContain("order");
    expect(ids("blocked")).not.toContain("order");
    expect(ids("allowed")).toContain("order");
  });

  it("marks the test-order step done from an existing order", () => {
    const steps = onboardingSteps(
      input({ orders: { count: 3, state: "ready", gate: "allowed" } })
    );

    expect(step(steps, "order")?.state).toBe("done");
  });

  it("deep-links QR to the first menu and falls back to the menu list", () => {
    const withMenu = onboardingSteps(
      input({ menus: { count: 1, state: "ready", firstMenuId: "m1" } })
    );
    const withoutMenu = onboardingSteps(input());

    expect(step(withMenu, "qr")?.href).toBe("/dashboard/menus/m1/qr");
    expect(step(withoutMenu, "qr")?.href).toBe("/dashboard/menus");
  });
});

describe("onboardingProgress", () => {
  it("counts only done steps and rounds the percentage", () => {
    const steps = onboardingSteps(
      input({
        businessName: "کافه رز",
        qrSeen: true,
        menus: { count: 1, state: "ready", firstMenuId: "m1" },
      })
    );

    expect(onboardingProgress(steps)).toEqual({
      total: 3,
      done: 3,
      percent: 100,
      allDone: true,
    });
  });

  it("keeps a menu-created-but-QR-unseen checklist at two thirds", () => {
    const steps = onboardingSteps(
      input({
        businessName: "کافه رز",
        menus: { count: 1, state: "ready", firstMenuId: "m1" },
      })
    );

    expect(onboardingProgress(steps)).toEqual({
      total: 3,
      done: 2,
      percent: 67,
      allDone: false,
    });
  });

  it("does not count a loading step as done", () => {
    const progress = onboardingProgress(
      onboardingSteps(input({ menus: { count: 0, state: "loading" } }))
    );

    expect(progress.done).toBe(0);
    expect(progress.percent).toBe(0);
    expect(progress.allDone).toBe(false);
  });

  it("has no all-done for an empty list", () => {
    expect(onboardingProgress([])).toEqual({
      total: 0,
      done: 0,
      percent: 0,
      allDone: false,
    });
  });
});

describe("shouldShowOnboarding", () => {
  it("hides after dismissal even with missing steps", () => {
    expect(shouldShowOnboarding(onboardingSteps(input()), true)).toBe(false);
  });

  it("hides when every visible step is done", () => {
    const steps = onboardingSteps(
      input({
        businessName: "کافه رز",
        qrSeen: true,
        menus: { count: 1, state: "ready", firstMenuId: "m1" },
      })
    );

    expect(shouldShowOnboarding(steps, false)).toBe(false);
  });

  it("stays visible while a step is missing or loading", () => {
    expect(shouldShowOnboarding(onboardingSteps(input()), false)).toBe(true);
    expect(
      shouldShowOnboarding(
        onboardingSteps(input({ menus: { count: 0, state: "loading" } })),
        false
      )
    ).toBe(true);
  });
});
