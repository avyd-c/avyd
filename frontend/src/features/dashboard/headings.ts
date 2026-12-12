/**
 * Heading rules for the dashboard shell.
 *
 * The page owns the route's single H1: `DashboardHeader` is desktop-only
 * chrome (`hidden md:block`), so a heading there would double the page title
 * at `md+` and vanish below it. `headings.spec.ts` walks every dashboard page
 * and pins one H1 per route, and pins the shell bar to zero headings.
 */

export type HeadingTag = {
  /** 1-6, from the tag name. */
  level: number;
  /** Offset of the opening tag in the source, for ordering. */
  index: number;
};

// Only opening tags: `</h1>` never matches because the slash follows `<`.
const HEADING_TAG = /<h([1-6])\b/g;
const PLAN_PROMPT = /<PlanUpgradePrompt\b/g;
// The page component's own returns sit at 0-4 spaces of indentation; a callback
// nested inside JSX is deeper and must not be mistaken for the enclosing block.
const PAGE_RETURN = /^ {0,4}return \(/gm;

function enclosingPageReturn(source: string, index: number): number {
  let start = 0;
  for (const match of source.matchAll(PAGE_RETURN)) {
    const at = match.index ?? 0;
    if (at > index) break;
    start = at;
  }
  return start;
}

/** Every heading tag in the source, in document order. */
export function headingTags(source: string): HeadingTag[] {
  const tags: HeadingTag[] = [];
  for (const match of source.matchAll(HEADING_TAG)) {
    tags.push({ level: Number(match[1]), index: match.index ?? 0 });
  }
  return tags;
}

/** How many H1 tags the source contains. */
export function h1Count(source: string): number {
  return headingTags(source).filter((tag) => tag.level === 1).length;
}

/**
 * Offsets of `PlanUpgradePrompt` usages that render before any H1 in their
 * return block. A plan-gated early return that only contains the prompt leaves
 * the route with an H2-only document, so each one must sit after an `<h1>`
 * (or after a `{pageTitle}` variable that holds one).
 */
export function planPromptsWithoutHeading(source: string): number[] {
  const offenders: number[] = [];
  for (const match of source.matchAll(PLAN_PROMPT)) {
    const index = match.index ?? 0;
    const blockStart = enclosingPageReturn(source, index);
    const before = source.slice(blockStart, index);
    const hasHeading =
      /<h1\b/.test(before) || before.includes("{pageTitle}");
    if (!hasHeading) offenders.push(index);
  }
  return offenders;
}
