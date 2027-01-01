import { describe, expect, it } from "vitest";
import {
  extractHeadings,
  parseInline,
  parseMarkdown,
  type Inline,
} from "./markdown";

const UUID = "123e4567-e89b-42d3-a456-426614174000";

function allInline(blocks: ReturnType<typeof parseMarkdown>): Inline[] {
  const out: Inline[] = [];
  for (const block of blocks) {
    if (block.type === "paragraph" || block.type === "blockquote") {
      out.push(...block.inline);
    }
    if (block.type === "list") {
      for (const item of block.items) out.push(...item);
    }
  }
  return out;
}

describe("parseMarkdown blocks", () => {
  it("parses a heading with a sequential id", () => {
    const blocks = parseMarkdown("# عنوان اصلی\n\n## عنوان دوم");
    expect(blocks[0]).toEqual({
      type: "heading",
      level: 1,
      text: "عنوان اصلی",
      id: "heading-1",
    });
    expect(blocks[1]).toEqual({
      type: "heading",
      level: 2,
      text: "عنوان دوم",
      id: "heading-2",
    });
  });

  it("assigns heading ids sequentially for the table of contents", () => {
    const blocks = parseMarkdown(
      "# یک\n\nمتن\n\n### سه\n\n## دو\n\nمتن دیگر\n\n#### چهار"
    );
    expect(extractHeadings(blocks)).toEqual([
      { level: 1, text: "یک", id: "heading-1" },
      { level: 3, text: "سه", id: "heading-2" },
      { level: 2, text: "دو", id: "heading-3" },
      { level: 4, text: "چهار", id: "heading-4" },
    ]);
  });

  it("parses a paragraph", () => {
    expect(parseMarkdown("این یک پاراگراف است.")[0]).toEqual({
      type: "paragraph",
      inline: [{ type: "text", value: "این یک پاراگراف است." }],
    });
  });

  it("joins consecutive paragraph lines", () => {
    const blocks = parseMarkdown("خط اول\nخط دوم");
    expect(blocks[0]).toEqual({
      type: "paragraph",
      inline: [{ type: "text", value: "خط اول خط دوم" }],
    });
  });

  it("parses unordered and ordered lists", () => {
    const blocks = parseMarkdown("- یک\n- دو\n\n۱. اول\n۲. دوم");
    expect(blocks[0]).toEqual({
      type: "list",
      ordered: false,
      items: [
        [{ type: "text", value: "یک" }],
        [{ type: "text", value: "دو" }],
      ],
    });
    expect(blocks[1]).toMatchObject({ type: "list", ordered: true });
    const ordered = blocks[1];
    if (ordered.type === "list") expect(ordered.items).toHaveLength(2);
  });

  it("joins blockquote lines into one inline run", () => {
    const blocks = parseMarkdown("> نقل‌قول اول\n> ادامهٔ نقل‌قول");
    expect(blocks[0]).toEqual({
      type: "blockquote",
      inline: [{ type: "text", value: "نقل‌قول اول ادامهٔ نقل‌قول" }],
    });
  });

  it("parses a fenced code block without interpreting its content", () => {
    const blocks = parseMarkdown("```ts\nconst x = **نه**;\n```");
    expect(blocks[0]).toEqual({ type: "code", text: "const x = **نه**;" });
  });

  it("parses a horizontal rule", () => {
    expect(parseMarkdown("متن\n\n---\n\nمتن بعد")[1]).toEqual({ type: "hr" });
  });

  it("parses a GFM pipe table with raw cells", () => {
    const blocks = parseMarkdown(
      "| نام | قیمت |\n| --- | ---: |\n| پیتزا | ۱۰۰ |\n| نوشابه | ۵۰ |"
    );
    expect(blocks[0]).toEqual({
      type: "table",
      head: [["نام", "قیمت"]],
      rows: [
        ["پیتزا", "۱۰۰"],
        ["نوشابه", "۵۰"],
      ],
    });
  });
});

describe("parseInline", () => {
  it("parses bold, italic and code", () => {
    expect(parseInline("این **پررنگ** و *کج* و `کد` است")).toEqual([
      { type: "text", value: "این " },
      { type: "bold", children: [{ type: "text", value: "پررنگ" }] },
      { type: "text", value: " و " },
      { type: "italic", children: [{ type: "text", value: "کج" }] },
      { type: "text", value: " و " },
      { type: "code", value: "کد" },
      { type: "text", value: " است" },
    ]);
  });

  it("parses _italic_", () => {
    expect(parseInline("_تاکید_")).toEqual([
      { type: "italic", children: [{ type: "text", value: "تاکید" }] },
    ]);
  });

  it("parses internal and https links", () => {
    expect(parseInline("[راهنما](/help)")).toEqual([
      { type: "link", href: "/help", text: "راهنما" },
    ]);
    expect(parseInline("[سایت](https://example.com)")).toEqual([
      { type: "link", href: "https://example.com", text: "سایت" },
    ]);
  });

  it("does not turn a javascript: link into a link node", () => {
    const inline = parseInline("[کلیک](javascript:alert(1))");
    expect(inline.some((n) => n.type === "link")).toBe(false);
    expect(JSON.stringify(inline)).toContain("javascript:alert(1)");
  });

  it("does not turn protocol-relative // links into link nodes", () => {
    const inline = parseInline("[x](//evil.example/phish)");
    expect(inline.some((n) => n.type === "link")).toBe(false);
  });

  it("does not turn http:// links into link nodes", () => {
    const inline = parseInline("[x](http://example.com)");
    expect(inline.some((n) => n.type === "link")).toBe(false);
  });

  it("keeps a blog-media image as an image node", () => {
    expect(parseInline(`![تصویر](/blog-media/${UUID})`)).toEqual([
      { type: "image", src: `/blog-media/${UUID}`, alt: "تصویر" },
    ]);
  });

  it("drops an external image to literal text", () => {
    const inline = parseInline("![x](https://evil.example/a.png)");
    expect(inline.some((n) => n.type === "image")).toBe(false);
    expect(JSON.stringify(inline)).toContain("https://evil.example/a.png");
  });

  it("accepts an uppercase-UUID blog-media image (backend stores lowercase, authors may paste upper)", () => {
    const upper = UUID.toUpperCase();
    expect(parseInline(`![تصویر](/blog-media/${upper})`)).toEqual([
      { type: "image", src: `/blog-media/${upper}`, alt: "تصویر" },
    ]);
  });

  it("drops a blog-media path with the wrong shape to literal text", () => {
    const inline = parseInline("![x](/blog-media/not-a-uuid)");
    expect(inline.some((n) => n.type === "image")).toBe(false);
  });

  it("keeps raw HTML as plain text, never as markup", () => {
    const blocks = parseMarkdown("متن <script>alert(1)</script> پایان");
    const inline = allInline(blocks);
    expect(inline).toEqual([
      { type: "text", value: "متن <script>alert(1)</script> پایان" },
    ]);
  });

  it("leaves unclosed markers as literal text", () => {
    expect(parseInline("این **باز است")).toEqual([
      { type: "text", value: "این **باز است" },
    ]);
  });
});
