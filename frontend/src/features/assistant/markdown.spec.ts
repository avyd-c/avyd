import { describe, expect, it } from "vitest";
import { parseBlocks, parseInline } from "./markdown";

/**
 * The assistant's markdown subset, as a pure parser: `* ` bullets render as
 * list items (never a literal leading `*`), `*italic*` mid-line still works,
 * an unmatched `*` stays visible, and raw HTML is inert text — the component
 * renders text nodes, so `<script>` can never become markup.
 */

describe("parseBlocks lists", () => {
  it("renders `* افزودن کارمند` as a list item with no literal leading star", () => {
    expect(parseBlocks("* افزودن کارمند\n* ویرایش کارمند")).toEqual([
      { kind: "list", items: ["افزودن کارمند", "ویرایش کارمند"] },
    ]);
  });

  it("keeps `- ` bullets working", () => {
    expect(parseBlocks("- اول\n- دوم")).toEqual([
      { kind: "list", items: ["اول", "دوم"] },
    ]);
  });

  it("merges mixed `-` and `*` bullets into one list block", () => {
    expect(parseBlocks("- الف\n* ب\n- ج")).toEqual([
      { kind: "list", items: ["الف", "ب", "ج"] },
    ]);
  });

  it("does not treat a line-start `*italic*` (no space after `*`) as a bullet", () => {
    expect(parseBlocks("*مهم* است")).toEqual([
      { kind: "paragraph", lines: ["*مهم* است"] },
    ]);
  });

  it("keeps paragraphs and lists apart across blank lines", () => {
    expect(parseBlocks("مقدمه\n\n* یک\n* دو\n\nجمع‌بندی")).toEqual([
      { kind: "paragraph", lines: ["مقدمه"] },
      { kind: "list", items: ["یک", "دو"] },
      { kind: "paragraph", lines: ["جمع‌بندی"] },
    ]);
  });
});

describe("parseInline", () => {
  it("still parses `*italic*` mid-line", () => {
    expect(parseInline("این *مهم* است")).toEqual([
      { kind: "text", value: "این " },
      { kind: "italic", value: "مهم" },
      { kind: "text", value: " است" },
    ]);
  });

  it("parses `**bold**` and never eats it as italic", () => {
    expect(parseInline("**مهم** و *عادی*")).toEqual([
      { kind: "bold", value: "مهم" },
      { kind: "text", value: " و " },
      { kind: "italic", value: "عادی" },
    ]);
  });

  it("leaves an unmatched `*` visible as the character the model wrote", () => {
    expect(parseInline("توجه * نامشخص")).toEqual([
      { kind: "text", value: "توجه * نامشخص" },
    ]);
    expect(parseInline("قیمت *۱۰۰")).toEqual([
      { kind: "text", value: "قیمت *۱۰۰" },
    ]);
  });

  it("keeps list-item content inline-parsed by the caller", () => {
    const [block] = parseBlocks("* **افزودن** کارمند");
    expect(block).toEqual({ kind: "list", items: ["**افزودن** کارمند"] });
    if (block.kind !== "list") throw new Error("expected a list block");
    expect(parseInline(block.items[0])).toEqual([
      { kind: "bold", value: "افزودن" },
      { kind: "text", value: " کارمند" },
    ]);
  });
});

describe("raw HTML stays inert text", () => {
  it("treats `<script>` markup as plain text nodes", () => {
    const text = "<script>alert(1)</script>";
    const nodes = parseInline(text);
    expect(nodes).toEqual([{ kind: "text", value: text }]);
    expect(nodes.map((node) => node.value).join("")).toBe(text);
  });

  it("treats tag soup as a paragraph of text, reconstructed verbatim", () => {
    const text = "متن <b>مهم</b> و <img src=x onerror=alert(1)>";
    expect(parseBlocks(text)).toEqual([{ kind: "paragraph", lines: [text] }]);
    const nodes = parseInline(text);
    expect(nodes.every((node) => node.kind === "text")).toBe(true);
    expect(nodes.map((node) => node.value).join("")).toBe(text);
  });
});
