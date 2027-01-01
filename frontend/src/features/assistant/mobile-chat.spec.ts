import { describe, expect, it } from "vitest";
import {
  exitDestination,
  followUpPrompts,
  isNearBottom,
  keyboardViewportHeight,
  mergeDraftForPrompt,
  resolveBackAction,
} from "./mobile-chat";
import type { AssistantMessage, AssistantReport } from "./types";

/**
 * Focused-chat decisions (§2): follow the tail only when the reader is
 * there, Back closes layers before leaving, a starter never clobbers a
 * draft, and follow-ups come from the answer above them.
 */

const report = (overrides: Partial<AssistantReport>): AssistantReport => ({
  title: "گزارش فروش",
  period: "امروز",
  metrics: [{ label: "فروش کل", value: "100" }],
  ...overrides,
});

const assistant = (
  overrides: Partial<AssistantMessage>
): AssistantMessage => ({
  id: "a1",
  role: "assistant",
  text: "پاسخ",
  ...overrides,
});

describe("isNearBottom", () => {
  it("is true at the tail and within the threshold of it", () => {
    expect(
      isNearBottom({ scrollTop: 900, scrollHeight: 1000, clientHeight: 100 })
    ).toBe(true);
    expect(
      isNearBottom({ scrollTop: 820, scrollHeight: 1000, clientHeight: 100 })
    ).toBe(true);
  });

  it("is false while reading older messages", () => {
    expect(
      isNearBottom({ scrollTop: 0, scrollHeight: 1000, clientHeight: 100 })
    ).toBe(false);
  });

  it("treats content shorter than the viewport as the tail", () => {
    expect(
      isNearBottom({ scrollTop: 0, scrollHeight: 80, clientHeight: 100 })
    ).toBe(true);
  });
});

describe("back behaviour", () => {
  it("closes the sheet before the menu before leaving", () => {
    expect(resolveBackAction({ sheetOpen: true, menuOpen: true })).toBe(
      "close-sheet"
    );
    expect(resolveBackAction({ sheetOpen: false, menuOpen: true })).toBe(
      "close-menu"
    );
    expect(resolveBackAction({ sheetOpen: false, menuOpen: false })).toBe(
      "leave"
    );
  });

  it("exits to the previous page or to «بیشتر», never a guess", () => {
    expect(exitDestination(true)).toBe("back");
    expect(exitDestination(false)).toBe("/dashboard/more");
  });
});

describe("mergeDraftForPrompt", () => {
  it("fills an empty composer with the starter", () => {
    expect(mergeDraftForPrompt("", "گزارش فروش هفته گذشته را بده")).toBe(
      "گزارش فروش هفته گذشته را بده"
    );
    expect(mergeDraftForPrompt("   ", "سلام")).toBe("سلام");
  });

  it("never silently replaces an existing draft", () => {
    const merged = mergeDraftForPrompt(
      "موجودی برنج را بگو",
      "گزارش فروش هفته گذشته را بده"
    );
    expect(merged).toContain("موجودی برنج را بگو");
    expect(merged).toContain("گزارش فروش هفته گذشته را بده");
  });

  it("does not duplicate the same prompt", () => {
    expect(mergeDraftForPrompt("سلام", "سلام")).toBe("سلام");
  });
});

describe("followUpPrompts", () => {
  it("derives sales follow-ups from a sales report", () => {
    const prompts = followUpPrompts(assistant({ report: report({}) }));
    expect(prompts.length).toBeGreaterThan(0);
    expect(prompts.join(" ")).toContain("فروش");
  });

  it("offers the one-item stock check after a threshold limitation", () => {
    const prompts = followUpPrompts(
      assistant({
        report: report({
          title: "بررسی موجودی",
          metrics: [{ label: "اقلام رو به اتمام", value: "0" }],
        }),
      })
    );
    expect(prompts[0]).toContain("ماده مشخص");
  });

  it("stays quiet while an action awaits its decision", () => {
    const prompts = followUpPrompts(
      assistant({
        report: report({}),
        action: {
          id: "act-1",
          tool: "price_update",
          title: "تغییر قیمت",
          description: "",
          changes: [],
          args: {},
          risk: 1,
          status: "pending",
        },
      })
    );
    expect(prompts).toEqual([]);
  });

  it("stays quiet for a stored guide turn (capability_lookup, old period)", () => {
    const prompts = followUpPrompts(
      assistant({
        report: report({
          title: "قابلیت آوید · سفارش و صندوق فروش (POS)",
          metrics: [{ label: "مسیر صفحه", value: "/dashboard/pos" }],
        }),
        evidence: [
          {
            id: "e1",
            kind: "tool",
            tool: "capability_lookup",
            generatedAt: "2026-10-15T10:00:00.000Z",
          },
        ],
      })
    );
    expect(prompts).toEqual([]);
  });

  it("stays quiet for a valid POS guide (app_help evidence, no period)", () => {
    const prompts = followUpPrompts(
      assistant({
        report: {
          title: "قابلیت آوید · سفارش و صندوق فروش (POS)",
          metrics: [{ label: "مسیر صفحه", value: "/dashboard/pos" }],
        },
        evidence: [
          {
            id: "e1",
            kind: "tool",
            tool: "app_help",
            generatedAt: "2026-10-15T10:00:00.000Z",
          },
        ],
      })
    );
    expect(prompts).toEqual([]);
  });

  it("stays quiet for unknown reports — never the generic detail prompt", () => {
    const prompts = followUpPrompts(
      assistant({
        report: report({
          title: "گزارش مشتریان",
          metrics: [{ label: "تعداد مشتری", value: "3" }],
        }),
      })
    );
    expect(prompts).toEqual([]);
  });

  it("keeps sales follow-ups when business evidence backs the report", () => {
    const prompts = followUpPrompts(
      assistant({
        report: report({}),
        evidence: [
          {
            id: "e1",
            kind: "tool",
            tool: "sales_report",
            generatedAt: "2026-10-15T10:00:00.000Z",
          },
        ],
      })
    );
    expect(prompts.length).toBeGreaterThan(0);
    expect(prompts.join(" ")).toContain("فروش");
  });

  it("stays quiet for user turns, prose answers and clarifications", () => {
    expect(
      followUpPrompts({ id: "u1", role: "user", text: "سلام" })
    ).toEqual([]);
    expect(followUpPrompts(assistant({}))).toEqual([]);
    expect(
      followUpPrompts(
        assistant({
          report: report({}),
          clarification: {
            id: "c1",
            question: "کدام؟",
            expiresAt: "2026-12-09T10:05:00.000Z",
            options: [{ id: "o1", label: "الف" }],
          },
        })
      )
    ).toEqual([]);
  });
});

describe("keyboardViewportHeight", () => {
  it("pins to the visual height only for a keyboard-sized shrink", () => {
    expect(keyboardViewportHeight(800, 520)).toBe(520);
    expect(keyboardViewportHeight(800, 760)).toBeNull();
    expect(keyboardViewportHeight(800, 800)).toBeNull();
  });

  it("ignores missing or degenerate viewport values", () => {
    expect(keyboardViewportHeight(800, undefined)).toBeNull();
    expect(keyboardViewportHeight(800, null)).toBeNull();
    expect(keyboardViewportHeight(800, 0)).toBeNull();
    expect(keyboardViewportHeight(0, 400)).toBeNull();
  });
});
