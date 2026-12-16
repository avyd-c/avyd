import { describe, expect, it } from "vitest";
import {
  ELAPSED_DANGER_SECONDS,
  ELAPSED_WARNING_SECONDS,
  KITCHEN_COLUMNS,
  KITCHEN_POLL_MS,
  advanceReadyCue,
  canMarkReady,
  elapsedAt,
  elapsedHint,
  elapsedTone,
  formatElapsed,
  groupKitchenTickets,
  initialReadyCue,
  kitchenColumnCounts,
  kitchenColumnOf,
  nextKitchenPollDelay,
  sortKitchenTickets,
  sortStations,
  waitingSeconds,
} from "./board";

const ticket = (
  id: string,
  status: string,
  elapsedSeconds: number,
  extra: Record<string, unknown> = {}
) => ({
  id,
  orderNumber: `A-${id}`,
  status,
  kitchenEnteredAt: "2026-12-16T10:00:00.000Z",
  elapsedSeconds,
  ...extra,
});

describe("kitchen columns", () => {
  it("is the three kitchen statuses in lifecycle order", () => {
    expect(KITCHEN_COLUMNS.map((column) => column.status)).toEqual([
      "confirmed",
      "preparing",
      "ready",
    ]);
    for (const column of KITCHEN_COLUMNS) expect(column.label).not.toBe("");
  });

  it("maps only kitchen statuses and drops everything else", () => {
    expect(kitchenColumnOf("confirmed")).toBe("confirmed");
    expect(kitchenColumnOf("preparing")).toBe("preparing");
    expect(kitchenColumnOf("ready")).toBe("ready");
    for (const other of ["pending", "served", "completed", "cancelled", ""]) {
      expect(kitchenColumnOf(other)).toBeNull();
    }
  });

  it("groups into three zero-filled buckets, dropping non-kitchen rows", () => {
    const groups = groupKitchenTickets([
      ticket("a", "confirmed", 10),
      ticket("b", "preparing", 20),
      ticket("c", "ready", 30),
      ticket("d", "served", 40),
      ticket("e", "preparing", 50),
    ]);

    expect(Object.keys(groups)).toEqual(["confirmed", "preparing", "ready"]);
    expect(groups.confirmed.map((t) => t.id)).toEqual(["a"]);
    expect(groups.preparing.map((t) => t.id)).toEqual(["e", "b"]);
    expect(groups.ready.map((t) => t.id)).toEqual(["c"]);

    expect(groupKitchenTickets([])).toEqual({
      confirmed: [],
      preparing: [],
      ready: [],
    });
  });

  it("counts each column and ignores a non-kitchen status", () => {
    expect(
      kitchenColumnCounts([
        ticket("a", "confirmed", 1),
        ticket("b", "confirmed", 2),
        ticket("c", "ready", 3),
        ticket("d", "cancelled", 4),
      ])
    ).toEqual({ confirmed: 2, preparing: 0, ready: 1 });
  });
});

describe("sortKitchenTickets", () => {
  it("puts the longest wait first", () => {
    const sorted = sortKitchenTickets([
      ticket("short", "preparing", 5),
      ticket("long", "preparing", 500),
      ticket("mid", "preparing", 60),
    ]);
    expect(sorted.map((t) => t.id)).toEqual(["long", "mid", "short"]);
  });

  it("falls back to kitchenEnteredAt and then the order number on a tie", () => {
    const sorted = sortKitchenTickets([
      ticket("b", "preparing", 0, {
        kitchenEnteredAt: "2026-12-16T10:05:00.000Z",
        orderNumber: "B",
      }),
      ticket("a", "preparing", 0, {
        kitchenEnteredAt: "2026-12-16T10:05:00.000Z",
        orderNumber: "A",
      }),
      ticket("old", "preparing", 0, {
        kitchenEnteredAt: "2026-12-16T09:00:00.000Z",
        orderNumber: "Z",
      }),
    ]);
    expect(sorted.map((t) => t.id)).toEqual(["old", "a", "b"]);
  });

  it("does not mutate the input", () => {
    const input = [ticket("a", "preparing", 1), ticket("b", "preparing", 2)];
    const copy = [...input];
    sortKitchenTickets(input);
    expect(input).toEqual(copy);
  });
});

describe("waitingSeconds", () => {
  it("sanitises a missing, negative or non-finite value to zero", () => {
    expect(waitingSeconds({ id: "x", status: "ready", elapsedSeconds: 90.7 })).toBe(90);
    expect(waitingSeconds({ id: "x", status: "ready", elapsedSeconds: -5 })).toBe(0);
    expect(waitingSeconds({ id: "x", status: "ready", elapsedSeconds: NaN })).toBe(0);
    expect(waitingSeconds({ id: "x", status: "ready" })).toBe(0);
  });
});

describe("canMarkReady", () => {
  it("mirrors the backend's only kitchen move: preparing -> ready", () => {
    expect(canMarkReady("preparing")).toBe(true);
    for (const status of ["confirmed", "ready", "pending", "served", "cancelled"]) {
      expect(canMarkReady(status)).toBe(false);
    }
  });
});

describe("formatElapsed", () => {
  it("renders mm:ss in Persian digits", () => {
    expect(formatElapsed(0)).toBe("۰۰:۰۰");
    expect(formatElapsed(5)).toBe("۰۰:۰۵");
    expect(formatElapsed(65)).toBe("۰۱:۰۵");
    expect(formatElapsed(600)).toBe("۱۰:۰۰");
  });

  it("grows to h:mm:ss past the first hour", () => {
    expect(formatElapsed(3600)).toBe("۱:۰۰:۰۰");
    expect(formatElapsed(3661)).toBe("۱:۰۱:۰۱");
    expect(formatElapsed(7325)).toBe("۲:۰۲:۰۵");
  });

  it("reads a missing, negative or non-finite value as zero", () => {
    expect(formatElapsed(undefined)).toBe("۰۰:۰۰");
    expect(formatElapsed(null)).toBe("۰۰:۰۰");
    expect(formatElapsed(-9)).toBe("۰۰:۰۰");
    expect(formatElapsed(Infinity)).toBe("۰۰:۰۰");
  });
});

describe("elapsed tone and hint", () => {
  it("stays neutral until the warning threshold", () => {
    expect(elapsedTone(0)).toBe("neutral");
    expect(elapsedTone(ELAPSED_WARNING_SECONDS - 1)).toBe("neutral");
    expect(elapsedHint(ELAPSED_WARNING_SECONDS - 1)).toBeNull();
  });

  it("warns at five minutes and turns critical at ten", () => {
    expect(elapsedTone(ELAPSED_WARNING_SECONDS)).toBe("warning");
    expect(elapsedHint(ELAPSED_WARNING_SECONDS)).toBe("طول کشیده");
    expect(elapsedTone(ELAPSED_DANGER_SECONDS)).toBe("danger");
    expect(elapsedHint(ELAPSED_DANGER_SECONDS)).toBe("بحرانی");
  });

  it("treats a nonsense value as zero", () => {
    expect(elapsedTone(NaN)).toBe("neutral");
    expect(elapsedTone(undefined)).toBe("neutral");
  });
});

describe("elapsedAt", () => {
  it("advances the server value by whole monotonic seconds", () => {
    expect(elapsedAt(61, 0)).toBe(61);
    expect(elapsedAt(61, 999)).toBe(61);
    expect(elapsedAt(61, 1000)).toBe(62);
    expect(elapsedAt(61, 2500)).toBe(63);
  });

  it("never subtracts and never returns NaN", () => {
    expect(elapsedAt(10, -5000)).toBe(10);
    expect(elapsedAt(10, NaN)).toBe(10);
    expect(elapsedAt(NaN, 5000)).toBe(5);
    expect(elapsedAt(-10, 5000)).toBe(5);
  });
});

describe("advanceReadyCue", () => {
  const ready = (...ids: string[]) => ids.map((id) => ticket(id, "ready", 1));

  it("seeds silently on the first server answer", () => {
    // The bug this pins: an empty store warmed the cue on nothing, and the
    // first poll then announced every already-ready ticket.
    const { next, fresh } = advanceReadyCue(initialReadyCue(), [
      ...ready("a", "b"),
      ticket("c", "preparing", 2),
    ]);
    expect(fresh).toEqual([]);
    expect(next.warmed).toBe(true);
    expect([...next.announced]).toEqual(["a", "b"]);
  });

  it("announces only tickets that became ready after the seed", () => {
    const first = advanceReadyCue(initialReadyCue(), ready("a"));
    const second = advanceReadyCue(first.next, ready("a", "b"));
    expect(second.fresh).toEqual(["b"]);
    expect(advanceReadyCue(second.next, ready("a", "b")).fresh).toEqual([]);
  });

  it("dedupes repeated ids inside one answer", () => {
    const seeded = advanceReadyCue(initialReadyCue(), []).next;
    expect(advanceReadyCue(seeded, ready("a", "a")).fresh).toEqual(["a"]);
  });

  it("keeps a ticket announced after it leaves the ready column", () => {
    const seeded = advanceReadyCue(initialReadyCue(), []).next;
    const announced = advanceReadyCue(seeded, ready("a")).next;
    // Served: the ready column no longer carries it.
    const afterServe = advanceReadyCue(announced, [ticket("a", "served", 9)]);
    // Back on the board (a filter switch re-reads it): not a second cue.
    expect(advanceReadyCue(afterServe.next, ready("a")).fresh).toEqual([]);
  });

  it("ignores tickets that are not ready", () => {
    const seeded = advanceReadyCue(initialReadyCue(), []).next;
    expect(
      advanceReadyCue(seeded, [ticket("p", "preparing", 1)])
        .next.announced
    ).toEqual(new Set());
  });
});

describe("nextKitchenPollDelay", () => {
  it("is the base interval with no failures", () => {
    expect(nextKitchenPollDelay(0)).toBe(KITCHEN_POLL_MS);
  });

  it("stretches by one step per failure", () => {
    expect(nextKitchenPollDelay(1)).toBeGreaterThan(KITCHEN_POLL_MS);
    expect(nextKitchenPollDelay(2)).toBeGreaterThan(nextKitchenPollDelay(1));
  });

  it("jumps to the ceiling when the server said 429", () => {
    const throttled = { statusCode: 429 };
    expect(nextKitchenPollDelay(0, throttled)).toBe(300_000);
  });

  it("ignores a status-less failure", () => {
    expect(nextKitchenPollDelay(1, new Error("offline"))).toBe(
      nextKitchenPollDelay(1)
    );
  });
});

describe("sortStations", () => {
  it("orders active first, then sortOrder, then name", () => {
    const sorted = sortStations([
      { name: "بار", isActive: false, sortOrder: 0 },
      { name: "گریل", isActive: true, sortOrder: 2 },
      { name: "سالاد", isActive: true, sortOrder: 1 },
      { name: "دسر", isActive: true, sortOrder: 1 },
    ]);
    expect(sorted.map((s) => s.name)).toEqual(["دسر", "سالاد", "گریل", "بار"]);
  });

  it("does not mutate the input", () => {
    const input = [{ name: "b" }, { name: "a" }];
    const copy = [...input];
    sortStations(input);
    expect(input).toEqual(copy);
  });
});
