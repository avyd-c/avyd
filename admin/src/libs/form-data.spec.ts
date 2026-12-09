import { describe, expect, it } from "vitest";
import { objectToFormData } from "./form-data";

describe("objectToFormData", () => {
  it("appends primitives as strings", () => {
    const fd = objectToFormData({ name: "سارا", age: 30 });
    expect(fd.get("name")).toBe("سارا");
    expect(fd.get("age")).toBe("30");
  });

  it("nests objects with bracket keys", () => {
    const fd = objectToFormData({ user: { name: "سارا", city: "تهران" } });
    expect(fd.get("user[name]")).toBe("سارا");
    expect(fd.get("user[city]")).toBe("تهران");
  });

  it("serializes arrays with index bracket keys", () => {
    const fd = objectToFormData({ days: ["شنبه", "یکشنبه"] });
    expect(fd.get("days[0]")).toBe("شنبه");
    expect(fd.get("days[1]")).toBe("یکشنبه");
  });

  it("appends Files as-is", () => {
    const file = new File(["x"], "logo.png", { type: "image/png" });
    const fd = objectToFormData({ logo: file });
    expect(fd.get("logo")).toBeInstanceOf(File);
  });

  it("appends Dates as ISO strings", () => {
    const fd = objectToFormData({ at: new Date("2026-10-16T10:00:00.000Z") });
    expect(fd.get("at")).toBe("2026-10-16T10:00:00.000Z");
  });

  it("skips null and undefined values", () => {
    const fd = objectToFormData({ a: 1, b: null, c: undefined });
    expect(fd.has("a")).toBe(true);
    expect(fd.has("b")).toBe(false);
    expect(fd.has("c")).toBe(false);
  });
});
