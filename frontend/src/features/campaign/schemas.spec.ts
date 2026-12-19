import { describe, expect, it } from "vitest";
import {
  buildCreateCampaignBody,
  buildScheduleBody,
  buildTestSendBody,
  buildUpdateCampaignBody,
  campaignFormDefaults,
  campaignFormSchema,
  testAddressProblem,
  type CampaignFormValues,
} from "./schemas";

const values = (
  overrides: Partial<CampaignFormValues> = {},
): CampaignFormValues => ({
  id: "",
  name: "کمپین پاییزه",
  channel: "sms",
  segment: "all",
  inactiveDays: 30,
  body: "سلام به همه",
  ...overrides,
});

const parse = (input: Record<string, unknown>) =>
  campaignFormSchema.safeParse(input);

describe("campaignFormSchema", () => {
  it("accepts a complete campaign", () => {
    expect(parse(values()).success).toBe(true);
  });

  it("requires a name and a body", () => {
    expect(parse(values({ name: "  " })).success).toBe(false);
    expect(parse(values({ body: "  " })).success).toBe(false);
  });

  it("enforces the DTO length caps", () => {
    expect(parse(values({ name: "x".repeat(121) })).success).toBe(false);
    expect(parse(values({ body: "x".repeat(2001) })).success).toBe(false);
    expect(parse(values({ name: "x".repeat(120) })).success).toBe(true);
  });

  it("requires the inactive window only for the inactive segment", () => {
    const missing = parse(values({ segment: "inactive", inactiveDays: 0 }));
    expect(missing.success).toBe(false);
    if (!missing.success) {
      expect(missing.error.issues[0].path).toEqual(["inactiveDays"]);
    }
    expect(parse(values({ segment: "inactive", inactiveDays: 14 })).success).toBe(
      true,
    );
    expect(
      parse(values({ segment: "inactive", inactiveDays: 3651 })).success,
    ).toBe(false);
    // The field is hidden for every other segment, so its value is ignored.
    expect(parse(values({ segment: "loyal", inactiveDays: 0 })).success).toBe(
      true,
    );
  });
});

describe("form defaults", () => {
  it("starts a new campaign on the market's primary channel", () => {
    expect(campaignFormDefaults()).toMatchObject({
      id: "",
      channel: "sms",
      segment: "all",
      inactiveDays: 30,
    });
  });

  it("fills an edited campaign from its row", () => {
    const defaults = campaignFormDefaults({
      _id: "c-1",
      id: "c-1",
      name: "وفادارها",
      channel: "email",
      body: "ممنون",
      segment: "inactive",
      inactiveDays: 45,
      status: "draft",
      scheduledAt: null,
      sentAt: null,
      failedReason: "",
      createdAt: "",
      updatedAt: "",
    });
    expect(defaults).toMatchObject({
      id: "c-1",
      name: "وفادارها",
      channel: "email",
      segment: "inactive",
      inactiveDays: 45,
      body: "ممنون",
    });
  });
});

describe("request bodies", () => {
  it("keeps inactiveDays only for its segment on create", () => {
    expect(buildCreateCampaignBody(values({ segment: "loyal" }))).toEqual({
      name: "کمپین پاییزه",
      channel: "sms",
      body: "سلام به همه",
      segment: "loyal",
    });
    expect(
      buildCreateCampaignBody(values({ segment: "inactive", inactiveDays: 14 })),
    ).toMatchObject({ segment: "inactive", inactiveDays: 14 });
  });

  it("carries the id and every editable field on update", () => {
    expect(
      buildUpdateCampaignBody(
        values({ id: "c-1", channel: "push", segment: "debtors" }) as never,
      ),
    ).toEqual({
      id: "c-1",
      name: "کمپین پاییزه",
      channel: "push",
      body: "سلام به همه",
      segment: "debtors",
    });
  });

  it("validates exactly the address it would send", () => {
    expect(testAddressProblem("push", "")).toBeNull();
    expect(testAddressProblem("sms", "")).toBeTruthy();
    expect(testAddressProblem("sms", "09123456789")).toBeNull();
    expect(testAddressProblem("sms", "+989123456789")).toBeNull();
    expect(testAddressProblem("sms", "abc")).toBeTruthy();
    expect(testAddressProblem("email", "not-an-email")).toBeTruthy();
    expect(testAddressProblem("email", "owner@example.com")).toBeNull();

    // A spaced (or Persian-digit) phone passes the check only because the
    // body sends the same normalised string, never the raw one.
    expect(testAddressProblem("sms", "0912 345 6789")).toBeNull();
    expect(buildTestSendBody("c-1", "sms", "0912 345 6789")).toEqual({
      campaignId: "c-1",
      address: "09123456789",
    });
    expect(testAddressProblem("sms", "۰۹۱۲۳۴۵۶۷۸۹")).toBeNull();
    expect(buildTestSendBody("c-1", "sms", "۰۹۱۲۳۴۵۶۷۸۹")).toEqual({
      campaignId: "c-1",
      address: "09123456789",
    });
  });

  it("builds the test-send body without address for push or blank", () => {
    expect(buildTestSendBody("c-1", "push", "ignored")).toEqual({
      campaignId: "c-1",
    });
    expect(buildTestSendBody("c-1", "sms", "  ")).toEqual({ campaignId: "c-1" });
    expect(buildTestSendBody("c-1", "sms", " 09123456789 ")).toEqual({
      campaignId: "c-1",
      address: "09123456789",
    });
  });

  it("builds the schedule body and omits the date when cancelling", () => {
    const scheduled = buildScheduleBody("c-1", "2026-12-18T10:30");
    expect(scheduled.campaignId).toBe("c-1");
    expect(new Date(scheduled.scheduledAt as string).getTime()).not.toBeNaN();
    expect(buildScheduleBody("c-1", "")).toEqual({ campaignId: "c-1" });
  });
});
