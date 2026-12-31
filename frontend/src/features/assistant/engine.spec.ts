import { describe, expect, it } from "vitest";
import { buildAssistantReply } from "./engine";

/**
 * The demo engine must not repeat the screenshot leap (§3.2): a low-stock
 * threshold reading never becomes a weekend purchase quantity.
 */
describe("buildAssistantReply purchase questions", () => {
  it("states the data limit instead of ordering for the weekend", () => {
    const reply = buildAssistantReply("برای آخر هفته چه چیزی سفارش بدهم؟");
    expect(reply.text).not.toContain("کفاف نمی‌دهد");
    expect(reply.text).not.toContain("را سفارش بده");
    expect(reply.text).toContain("چه مقدار لازم دارید");
    expect(reply.report?.footer).toContain("مقدار خرید آخر هفته را مشخص نمی‌کند");
  });
});
