import { describe, expect, it } from "vitest";
import {
  createUpdateSubscriptionSchema,
  subscriptionDurationOptions,
  type AdminSubscription,
  type UpdateSubscriptionValues,
} from "@/schemas/subscription";
import {
  buildSubscriptionUpdatePayload,
  mergeSubscriptionRow,
  subscriptionToFormValues,
  toDate,
  toNoonISO,
} from "./subscription-form";

const ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const PLAN_ID = "7d444840-9dc0-11d1-b245-5ffdce74fad2";

const row: AdminSubscription = {
  id: ID,
  user: { id: "u1", name: "سارا", phonenumber: "09120000000", role: "user" },
  plan: { id: PLAN_ID, key: "plus", name: "پلاس", price: 129000 },
  planKey: "plus",
  durationInMonths: 6,
  pricePaid: 696600,
  originalAmount: 774000,
  discountAmount: 77400,
  discountCode: null,
  status: "completed",
  startDate: "2026-01-01T08:30:00.000Z",
  endDate: "2026-07-01T08:30:00.000Z",
  authority: null,
  refId: null,
  createdAt: "2026-01-01T08:00:00.000Z",
  updatedAt: "2026-01-01T08:00:00.000Z",
};

const START = "2026-01-01T12:00:00.000Z";
const END = "2026-07-01T12:00:00.000Z";

describe("toDate", () => {
  it("parses an ISO string", () => {
    expect(toDate(START)).toEqual(new Date(START));
  });

  it("returns undefined for empty, invalid or non-string values", () => {
    expect(toDate("")).toBeUndefined();
    expect(toDate(null)).toBeUndefined();
    expect(toDate(undefined)).toBeUndefined();
    expect(toDate("not-a-date")).toBeUndefined();
    expect(toDate(42)).toBeUndefined();
  });
});

describe("toNoonISO", () => {
  it("keeps the calendar day and pins the time to local noon", () => {
    const picked = new Date(2026, 0, 15, 8, 30);
    expect(toNoonISO(picked)).toBe(new Date(2026, 0, 15, 12).toISOString());
  });
});

describe("subscriptionDurationOptions", () => {
  it("offers the catalogue terms when the row has no duration", () => {
    expect(subscriptionDurationOptions(null)).toEqual([1, 6, 12]);
  });

  it("deduplicates a catalogue term", () => {
    expect(subscriptionDurationOptions(6)).toEqual([1, 6, 12]);
  });

  it("keeps a historical term selectable", () => {
    expect(subscriptionDurationOptions(3)).toEqual([1, 3, 6, 12]);
  });

  it("ignores zero and negative durations", () => {
    expect(subscriptionDurationOptions(0)).toEqual([1, 6, 12]);
    expect(subscriptionDurationOptions(-2)).toEqual([1, 6, 12]);
  });
});

describe("subscriptionToFormValues", () => {
  it("maps the editable fields and keeps dates as ISO strings", () => {
    expect(subscriptionToFormValues(row)).toEqual({
      id: ID,
      status: "completed",
      planId: PLAN_ID,
      durationInMonths: 6,
      pricePaid: 696600,
      startDate: row.startDate,
      endDate: row.endDate,
    });
  });

  it("drops a status the update DTO cannot carry", () => {
    const values = subscriptionToFormValues({ ...row, status: "expired" });
    expect(values.status).toBeUndefined();
  });

  it("maps null optionals to empty form fields", () => {
    const values = subscriptionToFormValues({
      ...row,
      plan: null,
      durationInMonths: null,
      pricePaid: null,
      startDate: null,
      endDate: null,
    });
    expect(values.planId).toBe("");
    expect(values.durationInMonths).toBeUndefined();
    expect(values.pricePaid).toBeUndefined();
    expect(values.startDate).toBe("");
    expect(values.endDate).toBe("");
  });
});

describe("buildSubscriptionUpdatePayload", () => {
  it("sends only the id and the changed status", () => {
    const payload = buildSubscriptionUpdatePayload({ id: ID, status: "pending" });
    expect(payload).toEqual({ id: ID, status: "pending" });
    expect(Object.keys(payload).sort()).toEqual(["id", "status"]);
  });

  it("drops empty optional fields", () => {
    const payload = buildSubscriptionUpdatePayload({
      id: ID,
      planId: "",
      startDate: "",
      endDate: "",
    });
    expect(payload).toEqual({ id: ID });
  });

  it("coerces numeric strings and keeps ISO dates", () => {
    const payload = buildSubscriptionUpdatePayload({
      id: ID,
      planId: PLAN_ID,
      durationInMonths: "6" as unknown as number,
      pricePaid: "129000" as unknown as number,
      startDate: START,
      endDate: END,
    });
    expect(payload.durationInMonths).toBe(6);
    expect(payload.pricePaid).toBe(129000);
    expect(payload.startDate).toBe(START);
    expect(payload.endDate).toBe(END);
  });

  it("strips an unknown key even if a caller sneaks it in", () => {
    const payload = buildSubscriptionUpdatePayload({
      id: ID,
      status: "completed",
      userId: "u1",
    } as unknown as UpdateSubscriptionValues);
    expect(Object.keys(payload).sort()).toEqual(["id", "status"]);
  });

  it("rejects an end date that is not after the start date", () => {
    expect(() =>
      buildSubscriptionUpdatePayload({
        id: ID,
        startDate: END,
        endDate: START,
      }),
    ).toThrow();
  });
});

describe("createUpdateSubscriptionSchema", () => {
  const schema = createUpdateSubscriptionSchema();

  it("accepts a partial update with only the id", () => {
    expect(schema.safeParse({ id: ID }).success).toBe(true);
  });

  it("accepts an end date after the start date", () => {
    expect(
      schema.safeParse({ id: ID, startDate: START, endDate: END }).success,
    ).toBe(true);
  });

  it("accepts a single date (partial update)", () => {
    expect(schema.safeParse({ id: ID, startDate: START }).success).toBe(true);
    expect(schema.safeParse({ id: ID, endDate: END }).success).toBe(true);
  });

  it("rejects an end date before the start date with a Persian endDate error", () => {
    const result = schema.safeParse({ id: ID, startDate: END, endDate: START });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues.find(
        (item) => item.path.join(".") === "endDate",
      );
      expect(issue?.message).toBe("تاریخ پایان باید بعد از تاریخ شروع باشد");
    }
  });

  it("rejects an end date equal to the start date", () => {
    const result = schema.safeParse({ id: ID, startDate: START, endDate: START });
    expect(result.success).toBe(false);
  });

  it("rejects a duration outside the configured terms", () => {
    const result = createUpdateSubscriptionSchema([1, 6, 12]).safeParse({
      id: ID,
      durationInMonths: 3,
    });
    expect(result.success).toBe(false);
  });

  it("keeps a historical term when it is the row's own duration", () => {
    const result = createUpdateSubscriptionSchema(
      subscriptionDurationOptions(3),
    ).safeParse({ id: ID, durationInMonths: 3 });
    expect(result.success).toBe(true);
  });

  it("rejects a negative price", () => {
    expect(
      schema.safeParse({ id: ID, pricePaid: -1 }).success,
    ).toBe(false);
  });

  it("rejects a non-uuid id", () => {
    expect(schema.safeParse({ id: "s1" }).success).toBe(false);
  });
});

describe("mergeSubscriptionRow", () => {
  it("merges the server row over the cached one", () => {
    const merged = mergeSubscriptionRow(row, {
      status: "pending",
      pricePaid: 100,
    });
    expect(merged.status).toBe("pending");
    expect(merged.pricePaid).toBe(100);
    expect(merged.id).toBe(row.id);
    expect(merged.user).toEqual(row.user);
  });

  it("keeps the row untouched for a message-only response", () => {
    expect(mergeSubscriptionRow(row, undefined)).toBe(row);
    expect(mergeSubscriptionRow(row, null)).toBe(row);
  });
});
