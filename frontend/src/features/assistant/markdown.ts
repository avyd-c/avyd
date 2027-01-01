/**
 * Pure parser for the assistant's own markdown: `**bold**`, `*italic*` and
 * `- item` / `* item` lists, paragraphs split on blank lines.
 *
 * Hand-rolled on purpose — the assistant emits exactly this much markdown and
 * nothing else, and a parser package would be a dependency for three cases.
 * Extracted from `AssistantMarkdown.tsx` so the block/inline decisions are
 * unit-tested without a DOM (`markdown.spec.ts`); the component only renders
 * these nodes as React text, so raw HTML (`<script>…`) stays inert text and
 * is never parsed as markup.
 */

export type InlineNode =
  | { kind: "text"; value: string }
  | { kind: "bold"; value: string }
  | { kind: "italic"; value: string };

export type Block =
  | { kind: "paragraph"; lines: string[] }
  | { kind: "list"; items: string[] };

/**
 * Both `-` and `*` start a list at line-start. The marker must be followed by
 * whitespace, so a line starting with `*italic*` (no space after `*`) is a
 * paragraph, not a bullet, and a `*` mid-line still means italic.
 */
const LIST_ITEM_PATTERN = /^(?:[-*])\s+(.+)$/;

export function parseInline(text: string): InlineNode[] {
  // `**bold**` is listed first so the double pair is never eaten by the single-`*`
  // rule, and neither span may cross a line break: a lone `*` the model typed on
  // one line must not swallow the rest of the paragraph. Built per call because a
  // module-level `/g` regex carries `lastIndex` between calls. An unmatched marker
  // is left alone, so the character the model wrote stays visible. Everything
  // else — including `<...>` — is plain text.
  const pattern = /\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/g;
  const nodes: InlineNode[] = [];
  let cursor = 0;
  let match = pattern.exec(text);

  while (match !== null) {
    if (match.index > cursor) {
      nodes.push({ kind: "text", value: text.slice(cursor, match.index) });
    }

    // Slicing the matched token keeps the value typed as `string` and makes the
    // bold/italic decision a property of the match, not of a group that may be
    // absent.
    nodes.push(
      match[0].startsWith("**")
        ? { kind: "bold", value: match[0].slice(2, -2) }
        : { kind: "italic", value: match[0].slice(1, -1) }
    );

    cursor = match.index + match[0].length;
    match = pattern.exec(text);
  }

  if (cursor < text.length) {
    nodes.push({ kind: "text", value: text.slice(cursor) });
  }

  return nodes;
}

/**
 * Blocks are separated by blank lines; everything between two blank lines is one
 * paragraph, unless its lines are list items. Single line breaks inside a
 * paragraph survive as breaks (`whitespace-pre-line`) rather than being folded
 * into a space, so a table-ish answer does not collapse into one long line.
 */
export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let lines: string[] = [];
  let items: string[] = [];

  const flushLines = () => {
    if (lines.length > 0) blocks.push({ kind: "paragraph", lines });
    lines = [];
  };

  const flushItems = () => {
    if (items.length > 0) blocks.push({ kind: "list", items });
    items = [];
  };

  for (const raw of text.split("\n")) {
    const line = raw.trim();

    if (line === "") {
      flushLines();
      flushItems();
      continue;
    }

    const item = LIST_ITEM_PATTERN.exec(line);

    if (item) {
      flushLines();
      items.push(item[1]);
      continue;
    }

    flushItems();
    lines.push(line);
  }

  flushLines();
  flushItems();

  return blocks;
}
