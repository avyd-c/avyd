import { describe, expect, it } from "vitest";
import {
  PUBLIC_STRINGS,
  type PublicStrings,
} from "@/features/i18n/public-strings";
import {
  hasComplaintReply,
  lookupFailureState,
  lookupTokenFromParam,
  publicComplaintStatusLabel,
  publicComplaintView,
} from "./public-view";
import type { PublicComplaint } from "./schemas";

const LOCALES = ["fa", "en", "ar", "tr"] as const;

const BASE: PublicComplaint = {
  status: "new",
  reply: "",
  repliedAt: null,
  createdAt: "2026-01-05T10:00:00.000Z",
};

describe("lookupTokenFromParam", () => {
  it("unwraps the route param and trims it", () => {
    expect(lookupTokenFromParam("abc")).toBe("abc");
    expect(lookupTokenFromParam(["abc", "def"])).toBe("abc");
    expect(lookupTokenFromParam("  abc  ")).toBe("abc");
  });

  it("returns an empty string for a missing segment", () => {
    expect(lookupTokenFromParam(undefined)).toBe("");
    expect(lookupTokenFromParam([])).toBe("");
  });
});

describe("publicComplaintStatusLabel", () => {
  const CASES: [string, keyof PublicStrings][] = [
    ["new", "complaint_status_new"],
    ["in_review", "complaint_status_in_review"],
    ["resolved", "complaint_status_resolved"],
    ["rejected", "complaint_status_rejected"],
  ];

  it("translates the four statuses in all four locales", () => {
    for (const [status, key] of CASES) {
      for (const lang of LOCALES) {
        expect(publicComplaintStatusLabel(lang, status), `${lang}.${status}`).toBe(
          PUBLIC_STRINGS[lang][key],
        );
      }
    }
  });

  it("falls back to the raw code for an unknown status", () => {
    expect(publicComplaintStatusLabel("en", "escalated")).toBe("escalated");
  });
});

describe("hasComplaintReply", () => {
  it("treats undefined, empty and whitespace-only as no reply", () => {
    expect(hasComplaintReply(undefined)).toBe(false);
    expect(hasComplaintReply(null)).toBe(false);
    expect(hasComplaintReply("")).toBe(false);
    expect(hasComplaintReply("   \n")).toBe(false);
  });

  it("accepts real text", () => {
    expect(hasComplaintReply(" پاسخ ")).toBe(true);
  });
});

describe("publicComplaintView", () => {
  it("decides once for a complaint with no reply yet", () => {
    const view = publicComplaintView("fa", { ...BASE, status: "in_review" });
    expect(view.hasReply).toBe(false);
    expect(view.replyText).toBe("");
    expect(view.repliedAt).toBeNull();
    expect(view.statusLabel).toBe(PUBLIC_STRINGS.fa.complaint_status_in_review);
    expect(view.createdAt).toBe(BASE.createdAt);
  });

  it("never shows a date for a blank reply, even if the server sent one", () => {
    const view = publicComplaintView("en", {
      ...BASE,
      reply: "   ",
      repliedAt: "2026-01-06T09:00:00.000Z",
    });
    expect(view.hasReply).toBe(false);
    expect(view.repliedAt).toBeNull();
  });

  it("trims a real reply and keeps its date", () => {
    const view = publicComplaintView("en", {
      ...BASE,
      status: "resolved",
      reply: "  Fixed it  ",
      repliedAt: "2026-01-07T08:30:00.000Z",
    });
    expect(view.hasReply).toBe(true);
    expect(view.replyText).toBe("Fixed it");
    expect(view.repliedAt).toBe("2026-01-07T08:30:00.000Z");
    expect(view.statusLabel).toBe(PUBLIC_STRINGS.en.complaint_status_resolved);
  });

  it("keeps a legacy reply that has no timestamp", () => {
    const view = publicComplaintView("fa", { ...BASE, reply: "پاسخ" });
    expect(view.hasReply).toBe(true);
    expect(view.repliedAt).toBeNull();
  });
});

describe("lookupFailureState", () => {
  it("treats a 404 envelope as not found", () => {
    expect(
      lookupFailureState({
        statusCode: 404,
        success: false,
        message: "شکایت پیدا نشد",
        data: null,
      }),
    ).toBe("not-found");
  });

  it("retries anything else", () => {
    expect(
      lookupFailureState({
        statusCode: 500,
        success: false,
        message: "خطای سرور",
        data: null,
      }),
    ).toBe("error");
    expect(lookupFailureState("خطای ناشناخته رخ داد.")).toBe("error");
    expect(lookupFailureState(undefined)).toBe("error");
  });
});
