import { describe, expect, it } from "vitest";
import { notifyOutcome } from "./notify-outcome";

const BASE = {
  complaintId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
};

describe("notifyOutcome", () => {
  it("reports an SMS send", () => {
    expect(
      notifyOutcome({ ...BASE, channel: "sms", notified: true }),
    ).toEqual({ kind: "sent", channel: "sms" });
  });

  it("reports an email send", () => {
    expect(
      notifyOutcome({ ...BASE, channel: "email", notified: true }),
    ).toEqual({ kind: "sent", channel: "email" });
  });

  it("keeps a failed delivery as its own kind, because the reply is saved", () => {
    expect(
      notifyOutcome({ ...BASE, channel: "sms", notified: false }),
    ).toEqual({ kind: "not-notified", channel: "sms" });
  });

  it("rejects an empty result instead of inventing a channel", () => {
    expect(notifyOutcome(null)).toEqual({ kind: "rejected" });
    expect(notifyOutcome(undefined)).toEqual({ kind: "rejected" });
  });
});
