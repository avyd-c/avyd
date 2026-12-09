import { describe, it, expect } from "vitest";
import {
  ASSISTANT_NOT_ACTIVE_MESSAGE,
  FALLBACK_STATUSES,
  classifyAssistantFailure,
  initialAssistantMessages,
  isAssistantDemoEnabled,
} from "./demo";

/**
 * W0-08 removes fabricated figures from the default build. The flag, the
 * fallback decision and the greeting are pure so they can be tested without a
 * DOM, a browser bundle, or a running backend (`CONVENTIONS-frontend.md`).
 */

describe("isAssistantDemoEnabled", () => {
  it("turns the demo on only when the baked flag is literally true", () => {
    expect(isAssistantDemoEnabled(undefined)).toBe(false);
    expect(isAssistantDemoEnabled("")).toBe(false);
    expect(isAssistantDemoEnabled("false")).toBe(false);
    expect(isAssistantDemoEnabled("0")).toBe(false);
    expect(isAssistantDemoEnabled("true")).toBe(true);
    expect(isAssistantDemoEnabled(" TRUE ")).toBe(true);
  });
});

describe("initialAssistantMessages", () => {
  it("starts with prose only — no fabricated report and no demo badge", () => {
    const messages = initialAssistantMessages();

    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ id: "greeting", role: "assistant" });
    expect(messages[0].report).toBeUndefined();
    expect(messages[0].demo).toBeUndefined();
    expect(messages[0].action).toBeUndefined();
  });
});

describe("classifyAssistantFailure", () => {
  it("keeps only 502/504 in the fallback set", () => {
    expect(FALLBACK_STATUSES).toEqual([502, 504]);
  });

  it("never enters the demo fallback when the flag is off", () => {
    for (const status of [404, 429, 502, 503, 504, undefined]) {
      expect(classifyAssistantFailure(status, false)).not.toBe("demo");
    }
    expect(classifyAssistantFailure(502, false)).toBe("retry");
    expect(classifyAssistantFailure(504, false)).toBe("retry");
    expect(classifyAssistantFailure(404, false)).toBe("retry");
  });

  it("surfaces 503 as a clear not-active rejection even in demo mode", () => {
    expect(classifyAssistantFailure(503, false)).toBe("not-active");
    expect(classifyAssistantFailure(503, true)).toBe("not-active");
    expect(ASSISTANT_NOT_ACTIVE_MESSAGE).toContain("فعال نیست");
  });

  it("falls back only for 502/504 and a network failure when the flag is on", () => {
    expect(classifyAssistantFailure(502, true)).toBe("demo");
    expect(classifyAssistantFailure(504, true)).toBe("demo");
    expect(classifyAssistantFailure(undefined, true)).toBe("demo");
    expect(classifyAssistantFailure(404, true)).toBe("retry");
    expect(classifyAssistantFailure(429, true)).toBe("retry");
  });
});
