import { describe, expect, it } from "vitest";
import {
  BLOG_SLUG_RE,
  imageSnippet,
  insertAtCursor,
  parsePreviewBlocks,
  wrapSelection,
} from "./blog-markdown";

const UUID = "123e4567-e89b-12d3-a456-426614174000";

describe("BLOG_SLUG_RE", () => {
  it("accepts lowercase kebab slugs", () => {
    expect(BLOG_SLUG_RE.test("hello-world-2")).toBe(true);
    expect(BLOG_SLUG_RE.test("a")).toBe(true);
  });

  it("rejects uppercase, spaces, leading/trailing/double hyphens", () => {
    expect(BLOG_SLUG_RE.test("Hello")).toBe(false);
    expect(BLOG_SLUG_RE.test("hello world")).toBe(false);
    expect(BLOG_SLUG_RE.test("-hello")).toBe(false);
    expect(BLOG_SLUG_RE.test("hello-")).toBe(false);
    expect(BLOG_SLUG_RE.test("hello--world")).toBe(false);
    expect(BLOG_SLUG_RE.test("")).toBe(false);
  });
});

describe("insertAtCursor", () => {
  it("inserts at the caret and lands after the snippet", () => {
    const result = insertAtCursor("hello world", 5, 5, "X");
    expect(result.text).toBe("helloX world");
    expect(result.cursor).toBe(6);
  });

  it("replaces the selection", () => {
    const result = insertAtCursor("hello world", 6, 11, "there");
    expect(result.text).toBe("hello there");
    expect(result.cursor).toBe(11);
  });

  it("clamps out-of-range positions", () => {
    const result = insertAtCursor("abc", -5, 99, "X");
    expect(result.text).toBe("X");
    expect(result.cursor).toBe(1);
  });
});

describe("wrapSelection", () => {
  it("wraps the selection for bold", () => {
    const result = wrapSelection("say hi now", 4, 6, "**", "**");
    expect(result.text).toBe("say **hi** now");
    expect(result.cursor).toBe(10);
  });

  it("inserts both markers with an empty selection", () => {
    const result = wrapSelection("ab", 1, 1, "**", "**");
    expect(result.text).toBe("a****b");
    expect(result.cursor).toBe(5);
  });
});

describe("imageSnippet", () => {
  it("builds a /blog-media/ image", () => {
    expect(imageSnippet("cover", UUID)).toBe(
      `![cover](/blog-media/${UUID})`,
    );
  });

  it("strips brackets and newlines from the alt text", () => {
    expect(imageSnippet("a]b[c\nd", UUID)).toBe(
      `![a b c d](/blog-media/${UUID})`,
    );
  });
});

describe("parsePreviewBlocks", () => {
  it("parses headings with their level", () => {
    const blocks = parsePreviewBlocks("# One\n\n## Two");
    expect(blocks).toEqual([
      expect.objectContaining({ type: "heading", level: 1, text: "One" }),
      expect.objectContaining({ type: "heading", level: 2, text: "Two" }),
    ]);
  });

  it("parses paragraphs with inline bold, italic, code and links", () => {
    const blocks = parsePreviewBlocks(
      "a **bold** *soft* `x` [link](/blog/articles/a) [ext](https://example.com)",
    );
    expect(blocks[0].type).toBe("paragraph");
    if (blocks[0].type === "paragraph") {
      const types = blocks[0].inline.map((node) => node.type);
      expect(types).toContain("bold");
      expect(types).toContain("italic");
      expect(types).toContain("code");
      expect(types).toContain("link");
      expect(blocks[0].text).toBe("a bold soft x link ext");
    }
  });

  it("keeps a javascript: link inert as plain text", () => {
    const blocks = parsePreviewBlocks("[click](javascript:alert(1))");
    expect(blocks).toHaveLength(1);
    if (blocks[0].type === "paragraph") {
      expect(
        blocks[0].inline.some((node) => node.type === "link"),
      ).toBe(false);
      expect(blocks[0].text).toBe("click");
    }
  });

  it("keeps raw HTML (including <script>) as literal text", () => {
    const blocks = parsePreviewBlocks("<script>alert(1)</script>");
    expect(blocks).toHaveLength(1);
    if (blocks[0].type === "paragraph") {
      expect(blocks[0].text).toBe("<script>alert(1)</script>");
      expect(
        blocks[0].inline.every((node) => node.type === "text"),
      ).toBe(true);
    }
  });

  it("parses unordered and ordered lists", () => {
    const blocks = parsePreviewBlocks("- one\n- two\n\n1. first\n2. second");
    expect(blocks).toEqual([
      expect.objectContaining({
        type: "list",
        ordered: false,
        text: "one\ntwo",
      }),
      expect.objectContaining({
        type: "list",
        ordered: true,
        text: "first\nsecond",
      }),
    ]);
  });

  it("parses blockquote, fenced code and hr", () => {
    const blocks = parsePreviewBlocks(
      ["> quoted **words**", "", "```", "const x = 1;", "```", "", "---"].join(
        "\n",
      ),
    );
    expect(blocks.map((block) => block.type)).toEqual([
      "blockquote",
      "code",
      "hr",
    ]);
    if (blocks[0].type === "blockquote") {
      expect(blocks[0].text).toBe("quoted words");
    }
    if (blocks[1].type === "code") {
      expect(blocks[1].text).toBe("const x = 1;");
    }
  });

  it("honours only /blog-media/<uuid> images", () => {
    const blocks = parsePreviewBlocks(
      `![alt](/blog-media/${UUID}) ![bad](https://evil.example/x.png)`,
    );
    expect(blocks[0].type).toBe("paragraph");
    if (blocks[0].type === "paragraph") {
      const images = blocks[0].inline.filter(
        (node) => node.type === "image",
      );
      expect(images).toHaveLength(1);
      expect(images[0]).toEqual(
        expect.objectContaining({ type: "image", alt: "alt", assetId: UUID }),
      );
      // The non-media image stays literal text.
      expect(blocks[0].text).toContain("![bad](https://evil.example/x.png)");
    }
  });

  it("returns no blocks for empty input", () => {
    expect(parsePreviewBlocks("")).toEqual([]);
    expect(parsePreviewBlocks("\n\n  \n")).toEqual([]);
  });
});
