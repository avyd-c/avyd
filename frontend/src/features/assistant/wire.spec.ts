import { describe, it, expect } from "vitest";
import { buildExecuteBody } from "./wire";

/**
 * The execute body is the idempotency seam: the server claims the exact turn
 * by `actionId`, and an L3 write demands the exact confirmation phrase. A body
 * builder makes both observable without a thunk, a store or a network.
 */

const base = {
  tool: "price_update" as const,
  args: { ids: ["item-1"] },
  actionId: "act-uuid-1",
  risk: 2 as const,
};

describe("buildExecuteBody", () => {
  it("builds the exact body: the server actionId, not a React key", () => {
    expect(buildExecuteBody(base)).toEqual({
      tool: "price_update",
      args: { ids: ["item-1"] },
      confirmation: true,
      actionId: "act-uuid-1",
    });
  });

  it("carries conversationId only when the conversation is already open", () => {
    expect(buildExecuteBody({ ...base, conversationId: "conv-1" })).toEqual({
      tool: "price_update",
      args: { ids: ["item-1"] },
      confirmation: true,
      conversationId: "conv-1",
      actionId: "act-uuid-1",
    });
    expect("conversationId" in buildExecuteBody(base)).toBe(false);
  });

  it("echoes the exact confirmation phrase only for risk=3", () => {
    expect(
      buildExecuteBody({
        ...base,
        risk: 3,
        confirmationText: "تأیید میکنم",
      })
    ).toEqual({
      tool: "price_update",
      args: { ids: ["item-1"] },
      confirmation: true,
      actionId: "act-uuid-1",
      confirmationText: "تأیید میکنم",
    });
  });

  it("omits an empty phrase, and ignores a phrase on a lower-risk action", () => {
    expect(
      "confirmationText" in
        buildExecuteBody({ ...base, risk: 3, confirmationText: "" })
    ).toBe(false);
    expect(
      "confirmationText" in
        buildExecuteBody({ ...base, risk: 3, confirmationText: undefined })
    ).toBe(false);
    expect(
      "confirmationText" in
        buildExecuteBody({
          ...base,
          risk: 2,
          confirmationText: "تأیید میکنم",
        })
    ).toBe(false);
  });
});
