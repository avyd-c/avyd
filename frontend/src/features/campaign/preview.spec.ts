import { describe, expect, it } from "vitest";
import { formatNumber } from "@/libs/price";
import {
  buildPreviewBody,
  previewSplitLabel,
  readCampaignPreview,
} from "./preview";

const payload = (data: unknown) => ({ data, message: "ok" });

describe("readCampaignPreview", () => {
  it("reads counts and the sample", () => {
    const preview = readCampaignPreview(
      payload({
        segment: "loyal",
        channel: "sms",
        eligible: 12,
        optedOut: 3,
        sample: [
          { customerId: "c-1", name: "سارا", address: "09120000000" },
          { customerId: null, name: "دستگاه", address: "…abcd" },
        ],
      }),
    );
    expect(preview).toEqual({
      segment: "loyal",
      channel: "sms",
      eligible: 12,
      optedOut: 3,
      sample: [
        { customerId: "c-1", name: "سارا", address: "09120000000" },
        { customerId: null, name: "دستگاه", address: "…abcd" },
      ],
    });
  });

  it("clamps counts and drops unreadable sample rows", () => {
    const preview = readCampaignPreview(
      payload({
        eligible: -4,
        optedOut: "3",
        sample: [{ name: "بدون نشانی" }, { name: "سارا", address: "a@b.co" }],
      }),
    );
    expect(preview).toMatchObject({
      eligible: 0,
      optedOut: 0,
      segment: "all",
      channel: "sms",
      sample: [{ customerId: null, name: "سارا", address: "a@b.co" }],
    });
  });

  it("is null for an unreadable body instead of a fake zero", () => {
    expect(readCampaignPreview(payload(null))).toBeNull();
    expect(readCampaignPreview(payload({ message: "no counts" }))).toBeNull();
    expect(readCampaignPreview(undefined)).toBeNull();
  });
});

describe("previewSplitLabel", () => {
  it("leads with the eligible count and adds the opt-out split only when real", () => {
    expect(previewSplitLabel({ eligible: 12, optedOut: 0 })).toBe(
      `${formatNumber(12)} گیرنده`,
    );
    expect(previewSplitLabel({ eligible: 12, optedOut: 3 })).toBe(
      `${formatNumber(12)} گیرنده · ${formatNumber(3)} انصراف‌داده`,
    );
  });
});

describe("buildPreviewBody", () => {
  it("sends only the campaign id", () => {
    expect(buildPreviewBody("c-1")).toEqual({ campaignId: "c-1" });
  });
});
