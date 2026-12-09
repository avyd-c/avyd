import { describe, expect, it } from "vitest";
import {
  nextTrackStep,
  ORDER_TRACK_STEPS,
  trackStepTimestamp,
} from "./order-timeline";
import type { OrderStatusEntryType } from "@/store/order/orderSlice";

/**
 * The timeline's two decisions: which step comes next, and when a step was
 * reached. Both fail quietly when wrong — a bad "next" invents a future, a bad
 * timestamp prints someone else's time — so they are pinned here. Pure helpers
 * only, no DOM: see `CONVENTIONS-frontend.md`.
 */

const entry = (
  over: Partial<OrderStatusEntryType> = {}
): OrderStatusEntryType => ({
  from: "pending",
  to: "confirmed",
  at: "2026-10-15T10:05:00.000Z",
  by: "owner",
  note: "",
  ...over,
});

describe("ORDER_TRACK_STEPS", () => {
  it("walks the kitchen in order and leaves cancelled out of the rail", () => {
    expect(ORDER_TRACK_STEPS).toEqual([
      "pending",
      "confirmed",
      "preparing",
      "ready",
      "served",
      "completed",
    ]);
    expect(ORDER_TRACK_STEPS).not.toContain("cancelled");
  });
});

describe("nextTrackStep", () => {
  it("hands back the step after the current one", () => {
    expect(nextTrackStep("pending")).toBe("confirmed");
    expect(nextTrackStep("confirmed")).toBe("preparing");
    expect(nextTrackStep("preparing")).toBe("ready");
    expect(nextTrackStep("ready")).toBe("served");
    expect(nextTrackStep("served")).toBe("completed");
  });

  it("returns null on a final state, a cancelled order or an unknown code", () => {
    expect(nextTrackStep("completed")).toBeNull();
    expect(nextTrackStep("cancelled")).toBeNull();
    expect(nextTrackStep("shipped")).toBeNull();
    expect(nextTrackStep("")).toBeNull();
  });
});

describe("trackStepTimestamp", () => {
  it("reads the moment the order moved into the step", () => {
    const history = [
      entry({
        from: "pending",
        to: "confirmed",
        at: "2026-10-15T10:05:00.000Z",
      }),
      entry({
        from: "confirmed",
        to: "preparing",
        at: "2026-10-15T10:12:00.000Z",
      }),
    ];
    expect(trackStepTimestamp(history, "confirmed")).toBe(
      "2026-10-15T10:05:00.000Z"
    );
    expect(trackStepTimestamp(history, "preparing")).toBe(
      "2026-10-15T10:12:00.000Z"
    );
  });

  it("stays empty when the step was never recorded", () => {
    expect(trackStepTimestamp([entry({ to: "confirmed" })], "ready")).toBeUndefined();
    expect(trackStepTimestamp([], "pending")).toBeUndefined();
    expect(trackStepTimestamp(null, "pending")).toBeUndefined();
    expect(trackStepTimestamp(undefined, "pending")).toBeUndefined();
  });

  it("prefers the first recording when history repeats a step", () => {
    const history = [
      entry({ to: "ready", at: "2026-10-15T10:20:00.000Z" }),
      entry({ to: "ready", at: "2026-10-15T10:25:00.000Z" }),
    ];
    expect(trackStepTimestamp(history, "ready")).toBe(
      "2026-10-15T10:20:00.000Z"
    );
  });

  it("ignores an entry with no moment at all", () => {
    expect(
      trackStepTimestamp([entry({ to: "ready", at: "" })], "ready")
    ).toBeUndefined();
  });
});
