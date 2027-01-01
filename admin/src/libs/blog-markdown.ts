/**
 * Pure markdown helpers for the blog editor (admin SPA).
 *
 * Two jobs:
 * 1. Textarea editing primitives (`insertAtCursor`, `wrapSelection`,
 *    `imageSnippet`) — positions in, `{ text, cursor }` out, so the editor
 *    page stays a thin DOM shell and the arithmetic is testable.
 * 2. `parsePreviewBlocks` — a small, safe block/inline parser for the
 *    preview pane. Raw HTML is never interpreted: it stays literal text.
 *    Links are only honoured for `/…` and `https://…` hrefs (anything else,
 *    e.g. `javascript:`, degrades to its plain label) and images only for
 *    `/blog-media/<uuid>` sources.
 */

/** Same slug rule as the backend: lowercase kebab, max length enforced by schema. */
export const BLOG_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const BLOG_SLUG_MAX_LENGTH = 80;

const UUID_RE =
  "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";

/** `/blog-media/<uuid>` — the only image source the preview honours. */
export const BLOG_MEDIA_SRC_RE = new RegExp(`^/blog-media/(${UUID_RE})$`);

export interface CursorEdit {
  text: string;
  /** Caret position in the new text. */
  cursor: number;
}

function safeIndex(value: number, length: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(Math.trunc(value), 0), length);
}

/** Clamp `[start, end)` into `[0, text.length]` with `start <= end`. */
function clampRange(
  text: string,
  start: number,
  end: number,
): { start: number; end: number } {
  const from = safeIndex(start, text.length);
  const to = Math.max(from, safeIndex(end, text.length));
  return { start: from, end: to };
}

/** Replace the selection `[start, end)` with `snippet`; caret lands after it. */
export function insertAtCursor(
  text: string,
  start: number,
  end: number,
  snippet: string,
): CursorEdit {
  const range = clampRange(text, start, end);
  const next =
    text.slice(0, range.start) + snippet + text.slice(range.end);
  return { text: next, cursor: range.start + snippet.length };
}

/**
 * Wrap the selection `[start, end)` with `before`/`after` (bold `**…**`,
 * a link `[…](https://)`). With an empty selection the markers are inserted
 * side by side. Caret lands after the closing marker.
 */
export function wrapSelection(
  text: string,
  start: number,
  end: number,
  before: string,
  after: string,
): CursorEdit {
  const range = clampRange(text, start, end);
  const selected = text.slice(range.start, range.end);
  const inserted = before + selected + after;
  const next =
    text.slice(0, range.start) + inserted + text.slice(range.end);
  return { text: next, cursor: range.start + inserted.length };
}

/** `![alt](/blog-media/<assetId>)` — brackets/newlines in alt are dropped. */
export function imageSnippet(alt: string, assetId: string): string {
  const cleanAlt = alt.replace(/[[\]\r\n]/g, " ").trim();
  return `![${cleanAlt}](/blog-media/${assetId})`;
}

// ---------------------------------------------------------------------------
// Preview parser
// ---------------------------------------------------------------------------

export type PreviewInline =
  | { type: "text"; text: string }
  | { type: "bold"; text: string; children: PreviewInline[] }
  | { type: "italic"; text: string; children: PreviewInline[] }
  | { type: "code"; text: string }
  | {
      type: "link";
      text: string;
      href: string;
      children: PreviewInline[];
    }
  | { type: "image"; alt: string; assetId: string; src: string };

export type PreviewBlock =
  | {
      type: "heading";
      level: number;
      text: string;
      inline: PreviewInline[];
    }
  | { type: "paragraph"; text: string; inline: PreviewInline[] }
  | {
      type: "list";
      ordered: boolean;
      text: string;
      items: { text: string; inline: PreviewInline[] }[];
    }
  | { type: "blockquote"; text: string; inline: PreviewInline[] }
  | { type: "code"; text: string }
  | { type: "hr" };

/** Plain-text content of an inline run (image contributes its alt). */
export function previewInlineText(inline: PreviewInline[]): string {
  let out = "";
  for (const node of inline) {
    switch (node.type) {
      case "text":
      case "code":
        out += node.text;
        break;
      case "bold":
      case "italic":
      case "link":
        out += previewInlineText(node.children);
        break;
      case "image":
        out += node.alt;
        break;
    }
  }
  return out;
}

function isSafePreviewHref(href: string): boolean {
  if (href.startsWith("https://")) return true;
  // Site-relative only; `//host` is protocol-relative and stays inert.
  return href.startsWith("/") && !href.startsWith("//");
}

// Href may contain one balanced parenthesis pair, e.g. `javascript:alert(1)`.
const IMAGE_AT_RE = /^!\[([^\]]*)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/;
const LINK_AT_RE = /^\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/;

export function parsePreviewInline(input: string): PreviewInline[] {
  const nodes: PreviewInline[] = [];
  let buffer = "";

  const flush = () => {
    if (buffer !== "") {
      nodes.push({ type: "text", text: buffer });
      buffer = "";
    }
  };

  let i = 0;
  while (i < input.length) {
    const rest = input.slice(i);
    const char = input[i];

    // Image: only /blog-media/<uuid> becomes an image; anything else is text.
    if (char === "!" && rest.startsWith("![")) {
      const match = IMAGE_AT_RE.exec(rest);
      if (match) {
        const media = BLOG_MEDIA_SRC_RE.exec(match[2]);
        if (media) {
          flush();
          nodes.push({
            type: "image",
            alt: match[1],
            assetId: media[1],
            src: match[2],
          });
        } else {
          buffer += match[0];
        }
        i += match[0].length;
        continue;
      }
    }

    // Link: safe hrefs link; unsafe hrefs degrade to the plain label text.
    if (char === "[") {
      const match = LINK_AT_RE.exec(rest);
      if (match) {
        if (isSafePreviewHref(match[2])) {
          flush();
          const children = parsePreviewInline(match[1]);
          nodes.push({
            type: "link",
            text: previewInlineText(children),
            href: match[2],
            children,
          });
        } else {
          buffer += match[1];
        }
        i += match[0].length;
        continue;
      }
    }

    // Inline code: literal until the closing backtick.
    if (char === "`") {
      const close = input.indexOf("`", i + 1);
      if (close !== -1) {
        flush();
        nodes.push({ type: "code", text: input.slice(i + 1, close) });
        i = close + 1;
        continue;
      }
    }

    // Bold (**) before italic (*) so `**x**` is not read as two italics.
    if (rest.startsWith("**") || rest.startsWith("__")) {
      const delim = rest.slice(0, 2);
      const close = input.indexOf(delim, i + 2);
      if (close !== -1 && close > i + 2) {
        flush();
        const children = parsePreviewInline(input.slice(i + 2, close));
        nodes.push({
          type: "bold",
          text: previewInlineText(children),
          children,
        });
        i = close + 2;
        continue;
      }
    }

    if (char === "*" || char === "_") {
      const underscoreWordChar =
        char === "_" &&
        i > 0 &&
        /[A-Za-z0-9]/.test(input[i - 1]);
      if (!underscoreWordChar) {
        const close = input.indexOf(char, i + 1);
        if (close !== -1 && close > i + 1) {
          flush();
          const children = parsePreviewInline(input.slice(i + 1, close));
          nodes.push({
            type: "italic",
            text: previewInlineText(children),
            children,
          });
          i = close + 1;
          continue;
        }
      }
    }

    buffer += char;
    i += 1;
  }

  flush();
  return nodes;
}

const HEADING_RE = /^\s{0,3}(#{1,6})\s+(.*)$/;
const HR_RE = /^\s*(-{3,}|\*{3,}|_{3,})\s*$/;
const BLOCKQUOTE_RE = /^\s{0,3}>\s?(.*)$/;
const UL_ITEM_RE = /^\s*[-*+]\s+(.*)$/;
const OL_ITEM_RE = /^\s*\d+[.)]\s+(.*)$/;
const FENCE_RE = /^\s*```/;

type BlockStarter = "code" | "heading" | "hr" | "blockquote" | "ul" | "ol";

function blockStarter(line: string): BlockStarter | null {
  if (FENCE_RE.test(line)) return "code";
  if (HEADING_RE.test(line)) return "heading";
  if (HR_RE.test(line)) return "hr";
  if (BLOCKQUOTE_RE.test(line)) return "blockquote";
  if (UL_ITEM_RE.test(line)) return "ul";
  if (OL_ITEM_RE.test(line)) return "ol";
  return null;
}

function toInlineParts(raw: string): { text: string; inline: PreviewInline[] } {
  const inline = parsePreviewInline(raw);
  return { text: previewInlineText(inline), inline };
}

/**
 * Parse markdown into preview blocks. Blank lines separate blocks; a
 * paragraph runs until a blank line or any other block starter. Fenced
 * code runs to its closing fence (or end of input).
 */
export function parsePreviewBlocks(markdown: string): PreviewBlock[] {
  const lines = markdown.split(/\r\n|\r|\n/);
  const blocks: PreviewBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim() === "") {
      i += 1;
      continue;
    }

    const starter = blockStarter(line);

    if (starter === "code") {
      i += 1;
      const collected: string[] = [];
      while (i < lines.length && !FENCE_RE.test(lines[i])) {
        collected.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // closing fence
      blocks.push({ type: "code", text: collected.join("\n") });
      continue;
    }

    if (starter === "hr") {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    if (starter === "heading") {
      const match = HEADING_RE.exec(line);
      if (match) {
        const rawContent = match[2].replace(/\s+#+\s*$/, "");
        blocks.push({
          type: "heading",
          level: match[1].length,
          ...toInlineParts(rawContent),
        });
      }
      i += 1;
      continue;
    }

    if (starter === "blockquote") {
      const collected: string[] = [];
      while (i < lines.length) {
        const match = BLOCKQUOTE_RE.exec(lines[i]);
        if (!match) break;
        collected.push(match[1]);
        i += 1;
      }
      blocks.push({
        type: "blockquote",
        ...toInlineParts(collected.join(" ").trim()),
      });
      continue;
    }

    if (starter === "ul" || starter === "ol") {
      const itemRe = starter === "ul" ? UL_ITEM_RE : OL_ITEM_RE;
      const items: { text: string; inline: PreviewInline[] }[] = [];
      while (i < lines.length) {
        const match = itemRe.exec(lines[i]);
        if (!match) break;
        items.push(toInlineParts(match[1].trim()));
        i += 1;
      }
      blocks.push({
        type: "list",
        ordered: starter === "ol",
        text: items.map((item) => item.text).join("\n"),
        items,
      });
      continue;
    }

    // Paragraph: consecutive plain lines until a blank line or a starter.
    const collected: string[] = [];
    while (i < lines.length) {
      if (lines[i].trim() === "") break;
      if (collected.length > 0 && blockStarter(lines[i]) !== null) break;
      collected.push(lines[i].trim());
      i += 1;
    }
    blocks.push({
      type: "paragraph",
      ...toInlineParts(collected.join(" ")),
    });
  }

  return blocks;
}
