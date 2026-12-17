import { describe, expect, it } from "vitest";
import {
  CAMPAIGN_CHANNEL_LABELS,
  CAMPAIGN_DISPATCH_STATUS_LABELS,
  CAMPAIGN_SEGMENT_LABELS,
  CAMPAIGN_STATUS_LABELS,
  campaignStatusLabel,
  campaignStatusTone,
  channelLabel,
  dispatchStatusLabel,
  dispatchStatusTone,
  failedReasonLabel,
  inactiveDaysLabel,
  segmentLabel,
  segmentNeedsInactiveDays,
} from "./labels";
import { formatNumber } from "@/libs/price";
import {
  CAMPAIGN_CHANNELS,
  CAMPAIGN_DISPATCH_STATUSES,
  CAMPAIGN_SEGMENTS,
  CAMPAIGN_STATUSES,
} from "./types";

describe("campaign labels", () => {
  it("has a Persian label for every wire value", () => {
    for (const value of CAMPAIGN_CHANNELS) {
      expect(CAMPAIGN_CHANNEL_LABELS[value]).toBeTruthy();
      expect(channelLabel(value)).toBe(CAMPAIGN_CHANNEL_LABELS[value]);
    }
    for (const value of CAMPAIGN_SEGMENTS) {
      expect(CAMPAIGN_SEGMENT_LABELS[value]).toBeTruthy();
      expect(segmentLabel(value)).toBe(CAMPAIGN_SEGMENT_LABELS[value]);
    }
    for (const value of CAMPAIGN_STATUSES) {
      expect(CAMPAIGN_STATUS_LABELS[value]).toBeTruthy();
      expect(campaignStatusLabel(value)).toBe(CAMPAIGN_STATUS_LABELS[value]);
    }
    for (const value of CAMPAIGN_DISPATCH_STATUSES) {
      expect(CAMPAIGN_DISPATCH_STATUS_LABELS[value]).toBeTruthy();
      expect(dispatchStatusLabel(value)).toBe(
        CAMPAIGN_DISPATCH_STATUS_LABELS[value],
      );
    }
  });

  it("echoes an unknown wire value instead of hiding it", () => {
    expect(channelLabel("fax")).toBe("fax");
    expect(segmentLabel("vip")).toBe("vip");
    expect(campaignStatusLabel("archived")).toBe("archived");
    expect(dispatchStatusLabel("bounced")).toBe("bounced");
  });

  it("maps campaign statuses to explicit tones", () => {
    expect(campaignStatusTone("draft")).toBe("neutral");
    expect(campaignStatusTone("scheduled")).toBe("info");
    expect(campaignStatusTone("sending")).toBe("warning");
    expect(campaignStatusTone("sent")).toBe("success");
    expect(campaignStatusTone("failed")).toBe("danger");
  });

  it("maps dispatch statuses to explicit tones", () => {
    expect(dispatchStatusTone("pending")).toBe("neutral");
    expect(dispatchStatusTone("sent")).toBe("success");
    expect(dispatchStatusTone("failed")).toBe("danger");
  });

  it("only asks for the inactive window on the inactive segment", () => {
    expect(segmentNeedsInactiveDays("inactive")).toBe(true);
    for (const segment of CAMPAIGN_SEGMENTS.filter((s) => s !== "inactive")) {
      expect(segmentNeedsInactiveDays(segment)).toBe(false);
    }
  });

  it("formats the inactive window in Persian digits", () => {
    expect(inactiveDaysLabel(30)).toBe(`${formatNumber(30)} روز`);
    expect(inactiveDaysLabel(3650)).toBe(`${formatNumber(3650)} روز`);
    expect(inactiveDaysLabel(null)).toBe("پیش‌فرض");
    expect(inactiveDaysLabel(0)).toBe("پیش‌فرض");
    expect(inactiveDaysLabel(Number.NaN)).toBe("پیش‌فرض");
  });

  it("translates stored failure keys and hides unknown ones", () => {
    expect(failedReasonLabel("campaign.send_failed")).toBe(
      "ارسال برای همه گیرندگان انجام نشد.",
    );
    expect(failedReasonLabel("campaign.no_recipients")).toBe(
      "مخاطبی برای این کمپین پیدا نشد.",
    );
    expect(failedReasonLabel("campaign.something_new")).toBeNull();
    expect(failedReasonLabel("provider timeout")).toBe("provider timeout");
    expect(failedReasonLabel("")).toBeNull();
    expect(failedReasonLabel(null)).toBeNull();
  });
});
