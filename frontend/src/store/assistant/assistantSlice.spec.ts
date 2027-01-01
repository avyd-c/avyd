import { describe, expect, it } from "vitest";
import reducer, { conversationSelected } from "./assistantSlice";
import { askAssistant } from "./action";

/**
 * Late-reply binding (§4): an answer attaches only to the conversation it
 * was asked from. Switching threads mid-flight must not park the reply —
 * or its error — in the thread now open, and the origin must be recorded
 * at send time (`pending`), not inferred from the transcript afterwards.
 */

const pending = (prompt: string) =>
  askAssistant.pending("req-1", prompt);

const fulfilled = (prompt: string, text = "پاسخ دستیار") =>
  askAssistant.fulfilled({ text }, "req-1", prompt);

const rejected = (prompt: string) =>
  askAssistant.rejected(
    new Error("failed"),
    "req-1",
    prompt,
    { statusCode: 503, success: false, message: "دستیار روی این سرور فعال نیست.", data: null }
  ) as never;

describe("assistantSlice late replies", () => {
  it("records the origin conversation when a question is sent", () => {
    const opened = reducer(
      undefined,
      conversationSelected({ id: "conv-a", turns: [] })
    );
    const sent = reducer(opened, pending("سلام"));
    expect(sent.pendingConversationId).toBe("conv-a");
    expect(sent.pending).toBe(true);
  });

  it("attaches the reply in the origin conversation", () => {
    const opened = reducer(
      undefined,
      conversationSelected({ id: "conv-a", turns: [] })
    );
    const sent = reducer(opened, pending("سلام"));
    const done = reducer(sent, fulfilled("سلام"));
    expect(
      done.messages.some(
        (message) => message.role === "assistant" && message.text === "پاسخ دستیار"
      )
    ).toBe(true);
    expect(done.pending).toBe(false);
    expect(done.pendingConversationId).toBeNull();
  });

  it("does not attach a late reply to a different open conversation", () => {
    const opened = reducer(
      undefined,
      conversationSelected({ id: "conv-a", turns: [] })
    );
    const sent = reducer(opened, pending("سلام"));
    const switched = reducer(
      sent,
      conversationSelected({ id: "conv-b", turns: [] })
    );
    const done = reducer(switched, fulfilled("سلام"));
    expect(done.activeConversationId).toBe("conv-b");
    expect(
      done.messages.some((message) => message.text === "پاسخ دستیار")
    ).toBe(false);
    expect(done.pending).toBe(false);
  });

  it("does not synthesize report/evidence/grounding for a prose-only reply", () => {
    // Seed a turn that carries the full structured payload (hydrated through
    // `turnsToMessages`), then answer the next question with bare prose —
    // the suppressed-guide shape. The new message must inherit nothing.
    const opened = reducer(
      undefined,
      conversationSelected({
        id: "conv-a",
        turns: [
          {
            role: "assistant",
            text: "گزارش فروش این است.",
            createdAt: "2026-12-27T10:00:00.000Z",
            report: {
              title: "گزارش فروش",
              period: "امروز",
              metrics: [{ label: "فروش کل", value: "100" }],
            },
            evidence: [
              {
                id: "e1",
                kind: "tool",
                tool: "sales_report",
                generatedAt: "2026-12-27T10:00:00.000Z",
              },
            ],
            grounding: {
              status: "verified",
              numericCheck: "passed",
              citationCheck: "passed",
              evidenceCount: 1,
            },
          },
        ],
      })
    );
    const prior = opened.messages.find((message) => message.report);
    expect(prior?.report?.title).toBe("گزارش فروش");
    expect(prior?.evidence).toHaveLength(1);
    expect(prior?.grounding?.status).toBe("verified");

    const sent = reducer(opened, pending("سؤال بعدی"));
    const done = reducer(sent, fulfilled("سؤال بعدی", "پاسخ متنی بدون کارت"));

    const fresh = done.messages[done.messages.length - 1];
    expect(fresh.role).toBe("assistant");
    expect(fresh.text).toBe("پاسخ متنی بدون کارت");
    expect(fresh.report).toBeUndefined();
    expect(fresh.evidence).toBeUndefined();
    expect(fresh.grounding).toBeUndefined();
  });

  it("does not surface a rejection in a different open conversation", () => {
    const opened = reducer(
      undefined,
      conversationSelected({ id: "conv-a", turns: [] })
    );
    const sent = reducer(opened, pending("سلام"));
    const switched = reducer(
      sent,
      conversationSelected({ id: "conv-b", turns: [] })
    );
    const done = reducer(switched, rejected("سلام"));
    expect(done.error).toBeNull();
    expect(done.pending).toBe(false);
  });
});
