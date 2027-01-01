import { describe, expect, it } from "vitest";
import { formatNumber } from "@/libs/price";
import {
  ASSISTANT_TRUNCATION_NOTICE,
  HELP_TOOL_IDS,
  clarificationChips,
  classifyTruncation,
  evidenceArgs,
  evidenceSummaries,
  groundingBadge,
  hasBusinessEvidence,
  isGuideMessage,
  isGuideReport,
  truncationNotice,
} from "./grounding";
import type {
  AssistantClarification,
  AssistantEvidence,
  AssistantGrounding,
  AssistantReport,
} from "./types";

/**
 * The three additive parts of an answer (#267): a clarification sends text,
 * not an id; evidence is readable without leaking a raw object; truncation is
 * a note, never an error.
 */

const clarification: AssistantClarification = {
  id: "c1",
  question: "کدام آیتم را منظورت بود؟",
  expiresAt: "2026-01-01T00:05:00.000Z",
  options: [
    { id: "item-1", label: "پیتزا مخصوص", hint: "منوی اصلی" },
    { id: "item-2", label: "پیتزا مخصوص" },
  ],
};

describe("clarificationChips", () => {
  it("keeps the server's order and sends text, never the id", () => {
    const chips = clarificationChips(clarification);
    expect(chips.map((chip) => chip.id)).toEqual(["item-1", "item-2"]);
    expect(chips.map((chip) => chip.message)).toEqual([
      "پیتزا مخصوص (منوی اصلی)",
      "پیتزا مخصوص",
    ]);
  });

  it("makes two options with the same label distinguishable by their hint", () => {
    const messages = clarificationChips({
      ...clarification,
      options: [
        { id: "a", label: "پیتزا مخصوص", hint: "منوی اصلی" },
        { id: "b", label: "پیتزا مخصوص", hint: "منوی شعبه دو" },
      ],
    }).map((chip) => chip.message);

    expect(messages).toEqual([
      "پیتزا مخصوص (منوی اصلی)",
      "پیتزا مخصوص (منوی شعبه دو)",
    ]);
    expect(new Set(messages).size).toBe(2);
  });

  it("keeps a hint when there is one and omits the key otherwise", () => {
    const [withHint, withoutHint] = clarificationChips(clarification);
    expect(withHint.hint).toBe("منوی اصلی");
    expect("hint" in withoutHint).toBe(false);
  });

  it("announces the hint to a screen reader", () => {
    const [withHint, withoutHint] = clarificationChips(clarification);
    expect(withHint.ariaLabel).toBe("پیتزا مخصوص — منوی اصلی");
    expect(withoutHint.ariaLabel).toBe("پیتزا مخصوص");
  });

  it("trims the label and drops a blank option", () => {
    expect(
      clarificationChips({
        ...clarification,
        options: [{ id: "x", label: "  پیتزا  " }, { id: "y", label: "   " }],
      }).map((chip) => chip.message)
    ).toEqual(["پیتزا"]);
  });

  it("returns [] without a clarification", () => {
    expect(clarificationChips(undefined)).toEqual([]);
  });
});

const baseEvidence: AssistantEvidence = {
  id: "e1",
  kind: "tool",
  tool: "sales_report",
  args: { days: 7, from: "2026-12-01", to: "2026-12-07" },
  rowCount: 12,
  window: { from: "2026-12-01", to: "2026-12-07" },
  sourceIds: ["menu-1", "menu-1", "", "item-2"],
  generatedAt: "2026-12-14T09:00:00.000Z",
};

describe("evidenceSummaries", () => {
  it("titles each entry with its Persian ordinal and tool", () => {
    expect(evidenceSummaries([baseEvidence])[0].title).toBe(
      `شاهد ${formatNumber(1)}: sales_report`
    );
  });

  it("keeps resolved args in the server's order and formats numbers in Persian", () => {
    expect(evidenceSummaries([baseEvidence])[0].args).toEqual([
      { key: "days", value: formatNumber(7) },
      { key: "from", value: "2026-12-01" },
      { key: "to", value: "2026-12-07" },
    ]);
  });

  it("carries rowCount, window and the deduplicated source ids", () => {
    const [row] = evidenceSummaries([baseEvidence]);
    expect(row.rowCount).toBe(12);
    expect(row.window).toEqual({ from: "2026-12-01", to: "2026-12-07" });
    expect(row.sourceIds).toEqual(["menu-1", "item-2"]);
  });

  it("omits a non-finite rowCount", () => {
    const [row] = evidenceSummaries([
      { ...baseEvidence, rowCount: Number.POSITIVE_INFINITY },
    ]);
    expect("rowCount" in row).toBe(false);
  });

  it("omits a half window", () => {
    const [row] = evidenceSummaries([
      { ...baseEvidence, window: { from: "2026-12-01", to: "" } },
    ]);
    expect("window" in row).toBe(false);
  });

  it("degrades a malformed entry instead of dropping it", () => {
    const [row] = evidenceSummaries([
      {
        id: "",
        kind: "tool",
        tool: "   ",
        sourceIds: ["", "x", "x", 5],
        generatedAt: "2026-12-14T09:00:00.000Z",
      } as unknown as AssistantEvidence,
    ]);

    expect(row.id).toBe("e1");
    expect(row.title).toBe(`شاهد ${formatNumber(1)}`);
    expect(row.sourceIds).toEqual(["x"]);
  });

  it("returns [] for no evidence", () => {
    expect(evidenceSummaries(undefined)).toEqual([]);
  });
});

describe("evidenceArgs", () => {
  it("renders booleans, arrays and nested objects readably", () => {
    expect(
      evidenceArgs({ create: true, ids: ["a", "b"], nested: { x: 1 } })
    ).toEqual([
      { key: "create", value: "بله" },
      { key: "ids", value: "a، b" },
      { key: "nested", value: '{"x":1}' },
    ]);
  });

  it("degrades null and NaN instead of printing them, and drops undefined", () => {
    expect(
      evidenceArgs({ none: null, missing: undefined, broken: Number.NaN })
    ).toEqual([
      { key: "none", value: "—" },
      { key: "broken", value: "—" },
    ]);
  });

  it("returns [] for absent args", () => {
    expect(evidenceArgs(undefined)).toEqual([]);
  });
});

describe("truncation", () => {
  it("classifies only an explicit true as capped", () => {
    expect(classifyTruncation(true)).toBe("capped");
    expect(classifyTruncation(false)).toBe("none");
    expect(classifyTruncation(undefined)).toBe("none");
  });

  it("returns the non-alarming Persian notice only when capped", () => {
    expect(truncationNotice(true)).toBe(ASSISTANT_TRUNCATION_NOTICE);
    expect(truncationNotice(false)).toBeUndefined();
    expect(truncationNotice(undefined)).toBeUndefined();
  });

  it("stays quiet when the report's own footer already says it", () => {
    expect(truncationNotice(true, true)).toBeUndefined();
    expect(truncationNotice(true, false)).toBe(ASSISTANT_TRUNCATION_NOTICE);
  });
});

const businessEvidence: AssistantEvidence[] = [
  {
    id: "e1",
    kind: "tool",
    tool: "sales_report",
    generatedAt: "2026-12-27T10:00:00.000Z",
  },
];

const helpEvidence: AssistantEvidence[] = [
  {
    id: "e1",
    kind: "tool",
    tool: "capability_lookup",
    generatedAt: "2026-12-27T10:00:00.000Z",
  },
];

const salesReport: AssistantReport = {
  title: "گزارش فروش",
  period: "امروز",
  metrics: [{ label: "فروش کل", value: "100" }],
};

/** The stored wrong turn: a guide card stamped with a period and verified. */
const storedGuideReport: AssistantReport = {
  title: "قابلیت آوید · سفارش و صندوق فروش (POS)",
  period: "امروز",
  metrics: [{ label: "مسیر صفحه", value: "/dashboard/pos" }],
};

const grounding = (
  overrides: Partial<AssistantGrounding> = {}
): AssistantGrounding => ({
  status: "verified",
  numericCheck: "passed",
  citationCheck: "passed",
  evidenceCount: 1,
  ...overrides,
});

describe("evidence dashboard link (سند §۴)", () => {
  it("maps a tool to its dashboard page and keeps document citations", () => {
    const [sales, doc] = evidenceSummaries([
      {
        id: "e1",
        kind: "tool",
        tool: "sales_report",
        generatedAt: "2026-12-27T10:00:00.000Z",
      },
      {
        id: "e2",
        kind: "document",
        tool: "app_help",
        sourcePath: "docs/03-backend/menu-and-content.md",
        chunkId: "c9",
        generatedAt: "2026-12-27T10:00:00.000Z",
      },
    ]);
    expect(sales.dashboardPath).toBe("/dashboard/reports");
    expect(doc.sourcePath).toBe("docs/03-backend/menu-and-content.md");
    expect(doc.dashboardPath).toBeUndefined();
    expect(doc.kind).toBe("document");
  });

  it("never puts a help tool id in a title; documents read as a guide source", () => {
    const titles = evidenceSummaries([
      {
        id: "e1",
        kind: "tool",
        tool: "app_help",
        generatedAt: "2026-12-27T10:00:00.000Z",
      },
      {
        id: "e2",
        kind: "tool",
        tool: "capability_lookup",
        generatedAt: "2026-12-27T10:00:00.000Z",
      },
      {
        id: "e3",
        kind: "document",
        sourcePath: "docs/guide.md",
        generatedAt: "2026-12-27T10:00:00.000Z",
      },
      {
        id: "e4",
        kind: "document",
        tool: "app_help",
        sourcePath: "docs/guide.md",
        generatedAt: "2026-12-27T10:00:00.000Z",
      },
    ]).map((row) => row.title);

    expect(titles).toEqual([
      "راهنمای آوید",
      "راهنمای آوید",
      "منبع راهنما",
      "راهنمای آوید",
    ]);
    for (const title of titles) {
      expect(title).not.toContain("app_help");
      expect(title).not.toContain("capability_lookup");
    }
    // Business tools keep the «شاهد N: tool» format.
    expect(evidenceSummaries(businessEvidence)[0].title).toBe(
      `شاهد ${formatNumber(1)}: sales_report`
    );
  });
});

describe("business vs guide evidence", () => {
  it("counts tool/computed runs outside the help set as business data", () => {
    expect(HELP_TOOL_IDS.has("app_help")).toBe(true);
    expect(HELP_TOOL_IDS.has("capability_lookup")).toBe(true);
    expect(hasBusinessEvidence(businessEvidence)).toBe(true);
    expect(
      hasBusinessEvidence([
        {
          id: "e1",
          kind: "computed",
          generatedAt: "2026-12-27T10:00:00.000Z",
        },
      ])
    ).toBe(true);
    expect(hasBusinessEvidence(helpEvidence)).toBe(false);
    expect(
      hasBusinessEvidence([
        {
          id: "e1",
          kind: "document",
          sourcePath: "docs/guide.md",
          generatedAt: "2026-12-27T10:00:00.000Z",
        },
      ])
    ).toBe(false);
    expect(hasBusinessEvidence(undefined)).toBe(false);
    expect(hasBusinessEvidence([])).toBe(false);
  });

  it("recognises guide titles, including the stored POS capability card", () => {
    expect(isGuideReport(storedGuideReport)).toBe(true);
    expect(
      isGuideReport({ title: "راهنمای آوید · منو", metrics: [] })
    ).toBe(true);
    expect(isGuideReport(salesReport)).toBe(false);
    expect(isGuideReport(undefined)).toBe(false);
  });

  it("calls a business-evidence-free help/document answer a guide message", () => {
    // Stored old shape: guide title + period + lone capability_lookup.
    expect(
      isGuideMessage({ report: storedGuideReport, evidence: helpEvidence })
    ).toBe(true);
    // Valid POS guide: app_help evidence, no period.
    expect(
      isGuideMessage({
        report: {
          title: "قابلیت آوید · سفارش و صندوق فروش (POS)",
          metrics: [{ label: "مسیر صفحه", value: "/dashboard/pos" }],
        },
        evidence: [
          {
            id: "e1",
            kind: "tool",
            tool: "app_help",
            generatedAt: "2026-12-27T10:00:00.000Z",
          },
        ],
      })
    ).toBe(true);
    // Document-only evidence is a guide even under a non-guide title.
    expect(
      isGuideMessage({
        evidence: [
          {
            id: "e1",
            kind: "document",
            sourcePath: "docs/guide.md",
            generatedAt: "2026-12-27T10:00:00.000Z",
          },
        ],
      })
    ).toBe(true);
    expect(
      isGuideMessage({ report: salesReport, evidence: businessEvidence })
    ).toBe(false);
    // No evidence at all (legacy/demo prose) is not a guide by evidence.
    expect(isGuideMessage({ report: salesReport })).toBe(false);
  });
});

describe("grounding badge (سند §۵)", () => {
  it("badges verified + business evidence + business report as success", () => {
    const badge = groundingBadge(grounding(), {
      evidence: businessEvidence,
      report: salesReport,
    });
    expect(badge?.tone).toBe("success");
    expect(badge?.label).toBe("مستند به دادهٔ واقعی");
  });

  it("gives the stored wrong turn no badge: verified but help-only", () => {
    expect(
      groundingBadge(grounding(), {
        evidence: helpEvidence,
        report: storedGuideReport,
      })
    ).toBeUndefined();
  });

  it("gives a valid guide (app_help, no period) no badge", () => {
    expect(
      groundingBadge(grounding(), {
        evidence: [
          {
            id: "e1",
            kind: "tool",
            tool: "app_help",
            generatedAt: "2026-12-27T10:00:00.000Z",
          },
        ],
        report: {
          title: "قابلیت آوید · سفارش و صندوق فروش (POS)",
          metrics: [{ label: "مسیر صفحه", value: "/dashboard/pos" }],
        },
      })
    ).toBeUndefined();
  });

  it("needs a business report/action for success, not evidence alone", () => {
    expect(
      groundingBadge(grounding(), { evidence: businessEvidence })
    ).toBeUndefined();
    expect(
      groundingBadge(grounding(), {
        evidence: businessEvidence,
        report: storedGuideReport,
      })
    ).toBeUndefined();
  });

  it("warns on partial + business, and stays quiet on partial + help-only", () => {
    expect(
      groundingBadge(grounding({ status: "partial", numericCheck: "failed" }), {
        evidence: businessEvidence,
        report: salesReport,
      })?.tone
    ).toBe("warning");
    expect(
      groundingBadge(grounding({ status: "partial", numericCheck: "failed" }), {
        evidence: helpEvidence,
        report: storedGuideReport,
      })
    ).toBeUndefined();
  });

  it("treats a failed numeric check as a warning, never success, business only", () => {
    expect(
      groundingBadge(grounding({ numericCheck: "failed" }), {
        evidence: businessEvidence,
        report: salesReport,
      })?.tone
    ).toBe("warning");
    expect(
      groundingBadge(grounding({ numericCheck: "failed" }), {
        evidence: helpEvidence,
        report: storedGuideReport,
      })
    ).toBeUndefined();
  });

  it("warns on unverified only with business evidence and a business card", () => {
    const unverified = grounding({
      status: "unverified",
      numericCheck: "n/a",
      citationCheck: "n/a",
      evidenceCount: 0,
    });
    const badge = groundingBadge(unverified, {
      evidence: businessEvidence,
      report: salesReport,
    });
    expect(badge?.tone).toBe("warning");
    expect(badge?.label).toContain("تأیید نشده");
    // Business evidence without the structured card: unbadged.
    expect(groundingBadge(unverified, { evidence: businessEvidence }))
      .toBeUndefined();
    // Help-only (guide card) never warns.
    expect(
      groundingBadge(unverified, {
        evidence: helpEvidence,
        report: storedGuideReport,
      })
    ).toBeUndefined();
    // No evidence at all: unbadged.
    expect(
      groundingBadge(unverified, { report: salesReport })
    ).toBeUndefined();
  });

  it("stays quiet without grounding or without any evidence", () => {
    expect(
      groundingBadge(undefined, {
        evidence: businessEvidence,
        report: salesReport,
      })
    ).toBeUndefined();
    expect(groundingBadge(grounding())).toBeUndefined();
  });
});
