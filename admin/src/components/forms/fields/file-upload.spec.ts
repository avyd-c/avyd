import { describe, expect, it } from "vitest";
import { shouldOpenFilePicker } from "./file-upload";

describe("shouldOpenFilePicker", () => {
  it("opens the picker on Enter or Space from the dropzone itself", () => {
    expect(shouldOpenFilePicker("Enter", true)).toBe(true);
    expect(shouldOpenFilePicker(" ", true)).toBe(true);
  });

  it("ignores every other key", () => {
    expect(shouldOpenFilePicker("Tab", true)).toBe(false);
    expect(shouldOpenFilePicker("Escape", true)).toBe(false);
    expect(shouldOpenFilePicker("a", true)).toBe(false);
  });

  it("ignores Enter/Space bubbling from a nested control", () => {
    expect(shouldOpenFilePicker("Enter", false)).toBe(false);
    expect(shouldOpenFilePicker(" ", false)).toBe(false);
  });
});
