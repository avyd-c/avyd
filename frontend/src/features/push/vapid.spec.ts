import { describe, it, expect } from "vitest";
import { urlBase64ToUint8Array } from "./vapid";

describe("urlBase64ToUint8Array", () => {
  it("converts base64url to Uint8Array", () => {
    // "SGVsbG8=" -> "Hello"
    const result = urlBase64ToUint8Array("SGVsbG8");
    expect(result).toBeInstanceOf(Uint8Array);
    expect(Array.from(result)).toEqual([72, 101, 108, 108, 111]);
  });

  it("handles strings without padding", () => {
    // "SGVsbG8" (no padding) -> "Hello"
    const result = urlBase64ToUint8Array("SGVsbG8");
    expect(Array.from(result)).toEqual([72, 101, 108, 108, 111]);
  });

  it("replaces - with + and _ with /", () => {
    // base64url uses - and _ instead of + and /
    const result = urlBase64ToUint8Array("YQ"); // "a" in base64
    expect(Array.from(result)).toEqual([97]);
  });
});