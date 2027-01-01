/**
 * A deliberately small, safe Markdown subset for blog article bodies.
 *
 * Safety is the point of the subset: raw HTML is never interpreted (`<...>`
 * stays plain text — the renderer emits it as a React text node, so it can
 * never become markup), links only survive when they are internal (`/...`)
 * or `https://...`, and images only survive when they point at our own
 * `/blog-media/<uuid>` assets. Everything else degrades to literal text.
 *
 * Block parsing is line-based; inline parsing is a single left-to-right
 * scan. Tables keep their raw cell strings — the renderer parses the
 * inline source of each cell.
 */

export type Inline =
  | { type: "text"; value: string }
  | { type: "bold"; children: Inline[] }
  | { type: "italic"; children: Inline[] }
  | { type: "code"; value: string }
  | { type: "link"; href: string; text: string }
  | { type: "image"; src: string; alt: string };

export type Block =
  | { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; text: string; id: string }
  | { type: "paragraph"; inline: Inline[] }
  | { type: "list"; ordered: boolean; items: Inline[][] }
  | { type: "blockquote"; inline: Inline[] }
  | { type: "code"; text: string }
  | { type: "hr" }
  | { type: "table"; head: string[][]; rows: string[][] };

// Canonical UUID shape, case-insensitive — must match the backend validator
// (backend/src/blog/blog-markdown.ts) and the admin preview parser exactly.
const BLOG_MEDIA_SRC =
  /^\/blog-media\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMAGE_RE = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?\)/;
const LINK_RE = /^\[([^\]]*)\]\(([^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'))?\)/;

function isSafeLinkHref(href: string): boolean {
  // Root-relative internal paths only: protocol-relative //host is external.
  if (href.startsWith("//")) return false;
  return href.startsWith("/") || href.startsWith("https://");
}

export function parseInline(source: string): Inline[] {
  const nodes: Inline[] = [];
  let buffer = "";
  let i = 0;

  const flush = () => {
    if (buffer) {
      nodes.push({ type: "text", value: buffer });
      buffer = "";
    }
  };

  while (i < source.length) {
    const rest = source.slice(i);

    // Code span: content is literal, never parsed further.
    if (rest.startsWith("`")) {
      const close = source.indexOf("`", i + 1);
      if (close > i + 1) {
        flush();
        nodes.push({ type: "code", value: source.slice(i + 1, close) });
        i = close + 1;
        continue;
      }
    }

    // Image: only our own blog media may become an <img>.
    if (rest.startsWith("![")) {
      const match = IMAGE_RE.exec(rest);
      if (match) {
        const [, alt, src] = match;
        if (BLOG_MEDIA_SRC.test(src)) {
          flush();
          nodes.push({ type: "image", src, alt });
        } else {
          buffer += match[0];
        }
        i += match[0].length;
        continue;
      }
    }

    // Link: internal or https only; anything else stays literal text.
    if (rest.startsWith("[")) {
      const match = LINK_RE.exec(rest);
      if (match) {
        const [, text, href] = match;
        if (isSafeLinkHref(href)) {
          flush();
          nodes.push({ type: "link", href, text });
        } else {
          buffer += match[0];
        }
        i += match[0].length;
        continue;
      }
    }

    // Bold (checked before italic so `**x**` is not read as two `*`s).
    if (rest.startsWith("**")) {
      const close = source.indexOf("**", i + 2);
      if (close > i + 2) {
        flush();
        nodes.push({
          type: "bold",
          children: parseInline(source.slice(i + 2, close)),
        });
        i = close + 2;
        continue;
      }
    }

    // Italic with `*` or `_`.
    const ch = source[i];
    if (ch === "*" || ch === "_") {
      const close = source.indexOf(ch, i + 1);
      if (close > i + 1) {
        flush();
        nodes.push({
          type: "italic",
          children: parseInline(source.slice(i + 1, close)),
        });
        i = close + 1;
        continue;
      }
    }

    buffer += ch;
    i += 1;
  }

  flush();
  return nodes;
}

const HEADING_RE = /^(#{1,6})\s+(.+?)\s*$/;
const UNORDERED_RE = /^\s*[-*+]\s+(.*)$/;
const ORDERED_RE = /^\s*[0-9۰-۹٠-٩]+[.)]\s+(.*)$/;
const BLOCKQUOTE_RE = /^\s*>\s?(.*)$/;
const FENCE_RE = /^\s*```/;

function isHrLine(line: string): boolean {
  const compact = line.replace(/\s/g, "");
  return /^(\*\*\*+|-{3,}|_{3,})$/.test(compact);
}

function splitTableRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|") && !row.endsWith("\\|")) row = row.slice(0, -1);
  return row.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

function isTableSeparator(line: string): boolean {
  if (!line.includes("|")) return false;
  const cells = splitTableRow(line);
  return (
    cells.length > 0 && cells.every((cell) => /^:?-{1,}:?$/.test(cell))
  );
}

function startsBlock(lines: string[], i: number): boolean {
  const line = lines[i];
  if (FENCE_RE.test(line)) return true;
  if (HEADING_RE.test(line.trim())) return true;
  if (isHrLine(line)) return true;
  if (BLOCKQUOTE_RE.test(line)) return true;
  if (UNORDERED_RE.test(line) || ORDERED_RE.test(line)) return true;
  if (line.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
    return true;
  }
  return false;
}

export function parseMarkdown(body: string): Block[] {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let headingCount = 0;
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim() === "") {
      i += 1;
      continue;
    }

    // Fenced code block (an unclosed fence runs to the end of the body).
    if (FENCE_RE.test(line)) {
      const text: string[] = [];
      i += 1;
      while (i < lines.length && !FENCE_RE.test(lines[i])) {
        text.push(lines[i]);
        i += 1;
      }
      i += 1; // consume the closing fence (or step past EOF harmlessly)
      blocks.push({ type: "code", text: text.join("\n") });
      continue;
    }

    // ATX heading. The id is positional (`heading-<n>`) so the table of
    // contents and the rendered sections can never drift apart.
    const heading = HEADING_RE.exec(line.trim());
    if (heading) {
      headingCount += 1;
      blocks.push({
        type: "heading",
        level: heading[1].length as 1 | 2 | 3 | 4 | 5 | 6,
        text: heading[2].replace(/\s+#+\s*$/, ""),
        id: `heading-${headingCount}`,
      });
      i += 1;
      continue;
    }

    if (isHrLine(line)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // Blockquote: consecutive `>` lines joined into one inline run.
    if (BLOCKQUOTE_RE.test(line)) {
      const parts: string[] = [];
      while (i < lines.length && BLOCKQUOTE_RE.test(lines[i])) {
        parts.push(BLOCKQUOTE_RE.exec(lines[i])?.[1] ?? "");
        i += 1;
      }
      blocks.push({
        type: "blockquote",
        inline: parseInline(parts.join(" ")),
      });
      continue;
    }

    // GFM pipe table.
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const head = [splitTableRow(line)];
      i += 2; // header + separator
      const rows: string[][] = [];
      while (
        i < lines.length &&
        lines[i].trim() !== "" &&
        lines[i].includes("|")
      ) {
        const cells = splitTableRow(lines[i]);
        rows.push(
          Array.from({ length: head[0].length }, (_, c) => cells[c] ?? "")
        );
        i += 1;
      }
      blocks.push({ type: "table", head, rows });
      continue;
    }

    // Lists: a run of same-kind items.
    const unordered = UNORDERED_RE.exec(line);
    const ordered = ORDERED_RE.exec(line);
    if (unordered || ordered) {
      const isOrdered = Boolean(ordered);
      const itemRe = isOrdered ? ORDERED_RE : UNORDERED_RE;
      const items: Inline[][] = [];
      while (i < lines.length) {
        const item = itemRe.exec(lines[i]);
        if (!item) break;
        items.push(parseInline(item[1]));
        i += 1;
      }
      blocks.push({ type: "list", ordered: isOrdered, items });
      continue;
    }

    // Paragraph: consecutive plain lines up to the next block starter.
    const parts: string[] = [];
    while (i < lines.length && lines[i].trim() !== "" && !startsBlock(lines, i)) {
      parts.push(lines[i].trim());
      i += 1;
    }
    blocks.push({ type: "paragraph", inline: parseInline(parts.join(" ")) });
  }

  return blocks;
}

export interface ExtractedHeading {
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  id: string;
}

export function extractHeadings(blocks: Block[]): ExtractedHeading[] {
  return blocks
    .filter((b): b is Extract< Block, { type: "heading" }> => b.type === "heading")
    .map((b) => ({ level: b.level, text: b.text, id: b.id }));
}
