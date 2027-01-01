import { describe, it, expect } from "vitest";
import {
  classifyExecuteFailure,
  formatActionExpiry,
  initialRecipeSelection,
  isActionExpired,
  mergeSelectionFor,
  toActionDraft,
  toExecuteRecipe,
  toRecipeBlock,
  toReport,
  turnsToMessages,
} from "./conversation-draft";
import type {
  AssistantRecipeBlock,
  AssistantRecipeIngredient,
  AssistantRole,
  AssistantTurn,
} from "./types";
import type { AssistantTurnResponse } from "./wire";

/**
 * A conversation is only as trustworthy as what comes back out of it: these
 * helpers read payloads the server stored without re-validating them, and they
 * decide whether a material the owner did NOT tick becomes a new inventory row.
 * Both fail quietly when wrong — a thrown render loses the chat, a wrong
 * `createIfMissing` writes data. Pure helpers only, no DOM: see
 * `CONVENTIONS-frontend.md`.
 */

const ingredient = (
  over: Partial<AssistantRecipeIngredient> = {}
): AssistantRecipeIngredient => ({
  name: "آرد",
  qty: 0.5,
  unit: "kg",
  matched: true,
  inventoryItemId: "inv-1",
  currentStock: 12000,
  baseUnit: "g",
  unitPrice: 45000,
  ...over,
});

const block = (
  over: Partial<AssistantRecipeBlock> = {}
): AssistantRecipeBlock => ({
  suggested: true,
  reason: "برای این آیتم به آرد و شیر نیاز است.",
  ingredients: [
    ingredient(),
    ingredient({
      name: "شیر",
      matched: false,
      inventoryItemId: null,
      currentStock: 0,
      baseUnit: "",
      unitPrice: 0,
    }),
  ],
  ...over,
});

const turn = (over: Partial<AssistantTurnResponse> = {}): AssistantTurnResponse => ({
  role: "assistant",
  text: "این هم گزارش شما.",
  createdAt: "2026-10-15T10:00:00.000Z",
  ...over,
});

describe("turnsToMessages", () => {
  it("re-attaches a stored report so the card renders again", () => {
    const { messages } = turnsToMessages([
      turn({
        report: {
          title: "گزارش فروش",
          period: "هفته گذشته",
          metrics: [{ label: "درآمد کل", value: "۱۰۰ تومان" }],
        },
      }),
    ]);

    expect(messages).toHaveLength(1);
    expect(messages[0].report?.title).toBe("گزارش فروش");
    expect(messages[0].id).toBe("2026-10-15T10:00:00.000Z");
  });

  it("re-attaches clarification, evidence, grounding and truncation (سند §۵)", () => {
    const { messages } = turnsToMessages([
      turn({
        clarification: {
          id: "cl1",
          question: "کدام چای؟",
          options: [
            { id: "o1", label: "چای", hint: "منوی کافه" },
            { id: "o2", label: "چای" },
          ],
          expiresAt: "2026-10-15T10:05:00.000Z",
        },
        evidence: [
          {
            id: "e1",
            kind: "document",
            tool: "app_help",
            sourcePath: "docs/x.md",
            generatedAt: "2026-10-15T10:00:00.000Z",
          },
        ],
        grounding: {
          status: "verified",
          numericCheck: "passed",
          citationCheck: "passed",
          evidenceCount: 1,
        },
        truncated: true,
      }),
    ]);

    expect(messages[0].clarification?.options).toHaveLength(2);
    expect(messages[0].clarification?.options[0].id).toBe("o1");
    expect(messages[0].evidence?.[0].sourcePath).toBe("docs/x.md");
    expect(messages[0].grounding?.status).toBe("verified");
    expect(messages[0].truncated).toBe(true);
  });

  it("drops a malformed clarification instead of half-rendering it", () => {
    const { messages } = turnsToMessages([
      turn({ clarification: { id: "cl1", options: "nope" } }),
    ]);
    expect(messages[0].clarification).toBeUndefined();
  });

  it("re-attaches a stored proposal as a pending, executable-shaped action", () => {
    const { messages } = turnsToMessages([
      turn({
        action: {
          tool: "menu_item",
          title: "افزودن نان ساندویچی",
          description: "یک آیتم جدید",
          changes: [{ label: "نام", to: "نان ساندویچی" }],
          recipe: block(),
          args: { name: "نان ساندویچی" },
        },
      }),
    ]);

    const action = messages[0].action;
    expect(action?.tool).toBe("menu_item");
    expect(action?.status).toBe("pending");
    expect(action?.args).toEqual({ name: "نان ساندویچی" });
    expect(action?.recipe?.ingredients).toHaveLength(2);
  });

  it("drops a malformed payload instead of throwing", () => {
    const malformed = [
      // A turn that is not an object at all.
      null,
      // A turn whose text is not a string.
      turn({ text: 42 as unknown as string }),
      // A role this client has no bubble for.
      turn({ role: "system" as unknown as AssistantRole }),
      // A report with no metrics array.
      turn({
        createdAt: "2026-10-15T10:01:00.000Z",
        report: { title: "بدون سنجه" },
      }),
      // A proposal with no change list.
      turn({
        createdAt: "2026-10-15T10:02:00.000Z",
        action: {
          tool: "menu_item",
          title: "بدون تغییر",
          description: "",
          changes: null,
        },
      }),
      // A proposal whose recipe is missing a resolved material.
      turn({
        createdAt: "2026-10-15T10:03:00.000Z",
        action: {
          tool: "menu_item",
          title: "رسپی ناقص",
          description: "",
          changes: [],
          recipe: {
            suggested: true,
            reason: "…",
            ingredients: [{ name: "آرد", qty: 1, unit: "kg", matched: true }],
          },
        },
      }),
    ] as unknown as AssistantTurnResponse[];

    let result = turnsToMessages([], 7);
    expect(() => {
      result = turnsToMessages(malformed, 7);
    }).not.toThrow();

    // The three unreadable turns are gone. The three that carry prose keep the
    // prose and lose only the card that could not be rebuilt from them.
    expect(result.messages.map((message) => message.text)).toEqual([
      "این هم گزارش شما.",
      "این هم گزارش شما.",
      "این هم گزارش شما.",
    ]);
    expect(result.messages[0].report).toBeUndefined();
    expect(result.messages[0].action).toBeUndefined();
    expect(result.messages[1].action).toBeUndefined();
    // A broken recipe costs the recipe, not the whole proposal.
    expect(result.messages[2].action?.tool).toBe("menu_item");
    expect(result.messages[2].action?.recipe).toBeUndefined();
    // Every surviving turn had its own `createdAt`, so none fell back to the
    // counter and the caller's `startId` is untouched.
    expect(result.nextId).toBe(7);
  });

  it("keeps the prose of a turn whose card could not be rebuilt", () => {
    const { messages } = turnsToMessages([turn({ report: "not-an-object" })]);

    expect(messages).toHaveLength(1);
    expect(messages[0].report).toBeUndefined();
    expect(messages[0].text).toBe("این هم گزارش شما.");
  });

  it("gives two turns with the same createdAt distinct ids and a fresh counter", () => {
    const { messages, nextId } = turnsToMessages(
      [
        turn({ role: "user", text: "سلام" }),
        turn({ role: "assistant", text: "سلام!" }),
      ],
      4
    );

    expect(messages.map((message) => message.id)).toEqual([
      "2026-10-15T10:00:00.000Z",
      "msg-4",
    ]);
    expect(nextId).toBe(5);
  });
});

describe("toExecuteRecipe", () => {
  it("omits createIfMissing on a matched row and includes it on an unmatched one", () => {
    const recipe = block();
    const execute = toExecuteRecipe(recipe, mergeSelectionFor(recipe.ingredients, initialRecipeSelection(recipe)));

    expect(execute?.create).toBe(true);
    expect(execute?.ingredients).toHaveLength(2);

    const [matched, unmatched] = execute!.ingredients;
    expect(matched).toEqual({
      name: "آرد",
      qty: 0.5,
      unit: "kg",
      inventoryItemId: "inv-1",
    });
    expect("createIfMissing" in matched).toBe(false);

    expect(unmatched).toEqual({
      name: "شیر",
      qty: 0.5,
      unit: "kg",
      createIfMissing: true,
    });
  });

  it("returns undefined when the owner declined the recipe", () => {
    const recipe = block();
    const choices = mergeSelectionFor(recipe.ingredients, initialRecipeSelection(recipe));

    expect(toExecuteRecipe(recipe, choices, false)).toBeUndefined();
    expect(toExecuteRecipe(undefined, choices)).toBeUndefined();
  });

  it("sends createIfMissing: false for an unmatched row the owner cleared", () => {
    const recipe = block();
    // Unticking the second material (شیر) only.
    const execute = toExecuteRecipe(recipe, [
      { ...recipe.ingredients[0], selected: true },
      { ...recipe.ingredients[1], selected: false },
    ]);

    expect(execute?.ingredients[1]).toEqual({
      name: "شیر",
      qty: 0.5,
      unit: "kg",
      createIfMissing: false,
    });
  });

  it("refuses to create a duplicate for a row that claims to be matched but has no id", () => {
    const recipe = block({
      ingredients: [
        ingredient({ matched: true, inventoryItemId: null }),
      ],
    });

    const execute = toExecuteRecipe(recipe, [
      { ...recipe.ingredients[0], selected: true },
    ]);

    expect(execute?.ingredients[0]).toEqual({
      name: "آرد",
      qty: 0.5,
      unit: "kg",
      createIfMissing: false,
    });
  });
});

describe("mergeSelectionFor", () => {
  it("keeps the server's order and defaults an untouched box to checked", () => {
    const ingredients = [
      ingredient({ name: "الف" }),
      ingredient({ name: "ب" }),
      ingredient({ name: "ج" }),
    ];

    const merged = mergeSelectionFor(ingredients, { 1: false });

    expect(merged.map((row) => row.name)).toEqual(["الف", "ب", "ج"]);
    expect(merged.map((row) => row.selected)).toEqual([true, false, true]);
  });
});

describe("the narrowing guards", () => {
  it("accepts a complete recipe block", () => {
    const parsed = toRecipeBlock(block());

    expect(parsed?.ingredients.map((row) => row.matched)).toEqual([
      true,
      false,
    ]);
  });

  it("rejects a recipe block with an empty ingredient list", () => {
    expect(toRecipeBlock({ ...block(), ingredients: [] })).toBeUndefined();
  });

  it("rejects a report with a malformed metric", () => {
    expect(
      toReport({
        title: "گزارش",
        period: "امروز",
        metrics: [{ label: "درآمد", value: { toman: 1 } }],
      })
    ).toBeUndefined();
  });

  it("accepts a report with no rows and no footer", () => {
    const parsed = toReport({
      title: "گزارش",
      period: "امروز",
      metrics: [],
    });

    expect(parsed?.rows).toBeUndefined();
    expect(parsed?.footer).toBeUndefined();
  });

  it("drops the recipe of an otherwise valid proposal, keeping the proposal", () => {
    const parsed = toActionDraft({
      tool: "menu_item",
      title: "آیتم",
      description: "",
      changes: [],
      recipe: "not-a-recipe",
    });

    expect(parsed?.tool).toBe("menu_item");
    expect(parsed?.recipe).toBeUndefined();
  });

  it("keeps a period-less guide report and omits the period key entirely", () => {
    const parsed = toReport({
      title: "قابلیت آوید · سفارش و صندوق فروش (POS)",
      metrics: [{ label: "مسیر صفحه", value: "/dashboard/pos" }],
    });

    expect(parsed?.title).toBe("قابلیت آوید · سفارش و صندوق فروش (POS)");
    expect(parsed?.metrics).toEqual([
      { label: "مسیر صفحه", value: "/dashboard/pos" },
    ]);
    expect(parsed?.period).toBeUndefined();
    expect(parsed !== undefined && "period" in parsed).toBe(false);
  });

  it("round-trips a stored guide turn with no period through turnsToMessages", () => {
    const { messages } = turnsToMessages([
      turn({
        report: {
          title: "راهنمای آوید · گزارش فروش",
          metrics: [{ label: "مسیر صفحه", value: "/dashboard/reports" }],
        },
      }),
    ]);

    expect(messages[0].report?.period).toBeUndefined();
    expect(messages[0].report?.metrics[0].value).toBe("/dashboard/reports");
  });

  it("keeps a report's provenance and truncation metadata", () => {
    const parsed = toReport({
      title: "گزارش فروش",
      period: "امروز",
      metrics: [],
      generatedAt: "2026-12-09T10:00:00.000Z",
      truncated: true,
      totalRows: 10000,
    });

    expect(parsed?.generatedAt).toBe("2026-12-09T10:00:00.000Z");
    expect(parsed?.truncated).toBe(true);
    expect(parsed?.totalRows).toBe(10000);
  });

  it("keeps the server binding fields of a stored proposal", () => {
    const parsed = toActionDraft({
      tool: "stock_adjust",
      title: "کاهش موجودی",
      description: "",
      changes: [],
      actionId: "act-uuid-9",
      risk: 3,
      expiresAt: "2026-12-09T10:05:00.000Z",
      confirmationText: "تأیید میکنم",
      args: { delta: -2 },
    });

    expect(parsed).toMatchObject({
      actionId: "act-uuid-9",
      risk: 3,
      expiresAt: "2026-12-09T10:05:00.000Z",
      confirmationText: "تأیید میکنم",
    });
  });
});

describe("W0-07 reloaded decisions", () => {
  const boundAction = {
    tool: "stock_adjust",
    title: "کاهش موجودی",
    description: "",
    changes: [{ label: "موجودی", to: "-۲" }],
    actionId: "act-uuid-9",
    risk: 3,
    expiresAt: "2026-12-09T10:05:00.000Z",
    confirmationText: "تأیید میکنم",
    args: { delta: -2 },
  };

  it("replays an applied turn as decided, with the binding fields intact", () => {
    const { messages } = turnsToMessages([
      turn({ actionStatus: "applied", action: boundAction }),
    ]);
    const action = messages[0].action;

    expect(action?.status).toBe("applied");
    expect(action?.actionId).toBe("act-uuid-9");
    expect(action?.risk).toBe(3);
    expect(action?.expiresAt).toBe("2026-12-09T10:05:00.000Z");
    expect(action?.confirmationText).toBe("تأیید میکنم");
    expect(action?.args).toEqual({ delta: -2 });
  });

  it("replays a dismissed turn as decided, not as a confirmable proposal", () => {
    const { messages } = turnsToMessages([
      turn({ actionStatus: "dismissed", action: boundAction }),
    ]);

    expect(messages[0].action?.status).toBe("dismissed");
  });

  it("treats an executing turn as in flight, not as a committed change", () => {
    const inFlight: AssistantTurn["actionStatus"] = "executing";
    const { messages } = turnsToMessages([
      turn({ actionStatus: inFlight, action: boundAction }),
    ]);

    expect(messages[0].action?.status).toBe("pending");
  });

  it("leaves an undecided turn pending", () => {
    const { messages } = turnsToMessages([turn({ action: boundAction })]);

    expect(messages[0].action?.status).toBe("pending");
  });
});

describe("classifyExecuteFailure", () => {
  it("treats a server envelope as a known rejection", () => {
    expect(
      classifyExecuteFailure({ statusCode: 400, message: "نامعتبر" })
    ).toBe("rejected");
    expect(
      classifyExecuteFailure({
        response: { status: 503, data: { statusCode: 503, message: "x" } },
      })
    ).toBe("rejected");
  });

  it("treats no-answer failures as an unknown result", () => {
    expect(classifyExecuteFailure("خطای ناشناخته رخ داد.")).toBe(
      "unknown-result"
    );
    expect(classifyExecuteFailure(new Error("Network Error"))).toBe(
      "unknown-result"
    );
    expect(classifyExecuteFailure(undefined)).toBe("unknown-result");
  });
});

describe("action expiry", () => {
  const now = Date.parse("2026-12-09T10:00:00.000Z");

  it("is not expired before the deadline, and expired at or after it", () => {
    const expiresAt = "2026-12-09T10:05:00.000Z";

    expect(isActionExpired(expiresAt, now)).toBe(false);
    expect(isActionExpired(expiresAt, Date.parse(expiresAt))).toBe(true);
    expect(isActionExpired(expiresAt, now + 6 * 60_000)).toBe(true);
  });

  it("never expires an action with no deadline or a malformed one", () => {
    expect(isActionExpired(undefined, now)).toBe(false);
    expect(isActionExpired("not-a-date", now)).toBe(false);
  });

  it("formats the deadline in Persian digits for the card", () => {
    // 10:00Z is 13:30 in the dashboard's Asia/Tehran timezone.
    expect(formatActionExpiry("2026-12-09T10:00:00.000Z")).toBe("۱۳:۳۰");
    expect(formatActionExpiry("not-a-date")).toBe("");
  });
});