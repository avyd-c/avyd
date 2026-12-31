/**
 * Grounding of one assistant answer (#266 / W1-04, W1-05).
 *
 * Every read tool that ran leaves an {@link AssistantEvidence} entry naming the
 * tool, the arguments it actually resolved to, the ids its output contained and
 * how many rows it covered. The model's prose is then checked against those
 * outputs: a number it printed is either a number a tool really reported or the
 * answer is not allowed to stand. This is deliberately small and deterministic
 * (no second model call, no retrieval) — it is the honest half of "never invent
 * a number", not a second assistant.
 */

/**
 * One piece of evidence behind an answer.
 *
 * The shape is the documented contract of `docs/10-assistant/README.md` §3.1
 * plus the additive `sourceIds`: the ids the tool output actually carried, so a
 * client can point at the rows a card was computed from. Ids are the owner's
 * own UUIDs and never leave this tenant's answer.
 */
export interface AssistantEvidence {
  /** `e1`, `e2`, … in the order the tools ran. */
  id: string;
  kind: 'tool' | 'document' | 'computed';
  tool?: string;
  args?: Record<string, unknown>;
  window?: { from: string; to: string };
  rowCount?: number;
  sourcePath?: string;
  chunkId?: string;
  /** Additive: ids present in the tool output (menu, item, inventory, …). */
  sourceIds?: string[];
  generatedAt: string;
}

/**
 * The self-assessment attached beside the evidence.
 *
 * `status` is `unverified` when nothing grounded the answer, `partial` when a
 * number could not be matched to a tool output, and `verified` otherwise.
 */
export interface AssistantGrounding {
  status: 'verified' | 'partial' | 'unverified';
  numericCheck: 'passed' | 'failed' | 'n/a';
  citationCheck: 'passed' | 'failed' | 'n/a';
  evidenceCount: number;
}

/**
 * Keys that must never reach the model (سند §۷, docs/10-assistant D1).
 *
 * A panel may show the owner a phone number; that does not make it model
 * input. Display names, amounts and counts stay — contact details, login
 * material and free complaint text never cross. Matched case-insensitively
 * on the key name, at any depth.
 */
export const ASSISTANT_MODEL_FORBIDDEN_KEYS = [
  'customerphone',
  'phone',
  'phonenumber',
  'mobile',
  'email',
  'address',
  'contact',
  'password',
  'passwordhash',
  'accesstoken',
  'refreshtoken',
  'token',
  'secret',
  'canceltoken',
  'lookuptoken',
  'lookuptokenhash',
] as const;

/**
 * A deep copy of a tool payload with every forbidden key removed.
 *
 * Applied to everything a tool hands back to the model in the loop; the card
 * the OWNER sees is built from the unredacted rows and keeps display names.
 * Free-text complaint bodies are excluded by their builders and additionally
 * by `forComplaints`, which also drops the `text`/`comment`/`reply` fields a
 * complaint payload would carry.
 */
export function redactForModel(
  value: unknown,
  options: { forComplaints?: boolean } = {},
): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => redactForModel(entry, options));
  }
  if (value === null || typeof value !== 'object') return value;
  const forbidden = new Set<string>(ASSISTANT_MODEL_FORBIDDEN_KEYS);
  if (options.forComplaints) {
    for (const key of ['text', 'comment', 'reply']) forbidden.add(key);
  }
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (forbidden.has(key.toLowerCase())) continue;
    out[key] = redactForModel(entry, options);
  }
  return out;
}

/** One answer cites at most this many tool runs; the rest are counted only. */
export const ASSISTANT_EVIDENCE_MAX = 8;

/** Ids kept per evidence entry: enough to name a whole confirmation card. */
export const ASSISTANT_EVIDENCE_SOURCE_ID_MAX = 50;

export interface EvidenceInput {
  /** Zero-based position of the tool run in this answer. */
  index: number;
  tool: string;
  args?: Record<string, unknown>;
  sourceIds?: readonly string[];
  rowCount?: number;
  window?: { from: string; to: string };
  now?: Date;
  /** `document` for knowledge chunks, `computed` for server-side merges. */
  kind?: 'tool' | 'document' | 'computed';
  /** Citation source path for a document chunk (سند §۲). */
  sourcePath?: string;
  chunkId?: string;
}

/**
 * One evidence entry for one tool run.
 *
 * The args are the resolved ones (ids, not the model's names), which is exactly
 * what the tool received; they carry no customer PII in this assistant.
 */
export function buildEvidence(input: EvidenceInput): AssistantEvidence {
  const sourceIds: string[] = [];
  const seen = new Set<string>();
  for (const raw of input.sourceIds ?? []) {
    if (typeof raw !== 'string') continue;
    const id = raw.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    sourceIds.push(id);
    if (sourceIds.length >= ASSISTANT_EVIDENCE_SOURCE_ID_MAX) break;
  }
  const args = input.args ?? {};
  return {
    id: `e${input.index + 1}`,
    kind: input.kind ?? 'tool',
    tool: input.tool,
    ...(input.sourcePath ? { sourcePath: input.sourcePath } : {}),
    ...(input.chunkId ? { chunkId: input.chunkId } : {}),
    ...(Object.keys(args).length ? { args } : {}),
    ...(input.window ? { window: input.window } : {}),
    ...(input.rowCount !== undefined ? { rowCount: input.rowCount } : {}),
    ...(sourceIds.length ? { sourceIds } : {}),
    generatedAt: (input.now ?? new Date()).toISOString(),
  };
}

/** Keys whose string value is an id, at any depth of a tool payload. */
const SOURCE_ID_KEYS = new Set([
  'id',
  '_id',
  'itemId',
  'itemIds',
  'menuItemId',
  'categoryId',
  'menuId',
  'inventoryItemId',
]);

/**
 * Every id-looking string in a tool payload, deduplicated and bounded.
 *
 * Used where a tool already returns rows: the ids are collected from the same
 * objects the numbers came from, so evidence and card can never disagree.
 * Arrays keep their parent key (`itemIds`) so each entry is still recognised.
 */
export function collectSourceIds(
  value: unknown,
  limit = ASSISTANT_EVIDENCE_SOURCE_ID_MAX,
): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const visit = (entry: unknown, key?: string): void => {
    if (found.length >= limit) return;
    if (typeof entry === 'string') {
      if (key && SOURCE_ID_KEYS.has(key) && entry.trim()) {
        const id = entry.trim();
        if (!seen.has(id)) {
          seen.add(id);
          found.push(id);
        }
      }
      return;
    }
    if (Array.isArray(entry)) {
      for (const row of entry) visit(row, key);
      return;
    }
    if (entry && typeof entry === 'object') {
      const record = entry as Record<string, unknown>;
      for (const [childKey, child] of Object.entries(record)) {
        visit(child, childKey);
      }
    }
  };
  visit(value);
  return found;
}

/**
 * Persian and Arabic-Indic digits as ASCII, one character at a time.
 *
 * A character loop rather than a regex with a `\u` range: the mapping is the
 * contract (۰→0 … ۹→9 and ٠→0 … ٩→9), and a code point outside those blocks is
 * kept verbatim so separators (٬ ٫) stay distinguishable.
 */
export function normalizeDigits(text: string): string {
  let normalized = '';
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x06f0 && code <= 0x06f9) {
      normalized += String(code - 0x06f0);
    } else if (code >= 0x0660 && code <= 0x0669) {
      normalized += String(code - 0x0660);
    } else {
      normalized += char;
    }
  }
  return normalized;
}

/**
 * The numeric value of every digit run in a text.
 *
 * Group separators (`,` `٬`) are dropped and the Arabic decimal separator (٫)
 * becomes a dot, so `۲۵۰٬۰۰۰`, `250,000` and `250000` are one value while
 * `12.5` stays distinct from `125`. Values, not spellings: the same amount must
 * match however the model formatted it.
 *
 * A run that still does not parse (two decimal dots, say) is kept verbatim
 * rather than dropped: a dropped token would read as "the answer printed no
 * number" and pass the check that exists to catch it.
 */
function numericTokens(text: string): string[] {
  const tokens: string[] = [];
  const pattern = /\d+(?:[.,٬٫]\d+)*/g;
  for (const match of normalizeDigits(text).match(pattern) ?? []) {
    const cleaned = match.replace(/[٬,]/g, '').replace(/٫/g, '.');
    const value = Number(cleaned);
    tokens.push(Number.isFinite(value) ? String(value) : match);
  }
  return tokens;
}

/**
 * Every number a text prints (exposed for tests and telemetry).
 *
 * Parsable runs are numbers; an unparsable run is returned as its raw token so
 * the caller can see it instead of losing it.
 */
export function extractNumbers(text: string): (number | string)[] {
  return numericTokens(text).map((token) => {
    const value = Number(token);
    return Number.isFinite(value) ? value : token;
  });
}

/**
 * Whether every number in the answer was reported by a tool.
 *
 * `n/a` when there is no tool output to check against (a prose-only answer is
 * not a data answer), `passed` when the answer prints no number at all, and
 * `failed` as soon as one printed number is absent from the corpus.
 */
export function checkNumericClaims(
  text: string,
  corpus: string,
): 'passed' | 'failed' | 'n/a' {
  if (!corpus.trim()) return 'n/a';
  const claims = numericTokens(text);
  if (claims.length === 0) return 'passed';
  const known = new Set(numericTokens(corpus));
  for (const claim of claims) {
    // An unparsable run is a claim that cannot be proven, even if the same
    // text appears in the corpus: two unreadable tokens being equal says
    // nothing about the number the model meant.
    if (!Number.isFinite(Number(claim))) return 'failed';
    if (!known.has(claim)) return 'failed';
  }
  return 'passed';
}

/** The part of a report the grounded fallback may repeat: tool output only. */
export interface GroundedReport {
  title: string;
  metrics: readonly { label: string; value: string }[];
}

/**
 * What replaces prose that printed an ungrounded number.
 *
 * Built exclusively from report titles and metric values, which are themselves
 * tool output: it is terse, but every number in it is one the owner can find on
 * the attached card. Empty only when there was no report at all, in which case
 * the caller keeps the original text and the grounding says `partial`.
 */
export function groundedFallback(reports: readonly GroundedReport[]): string {
  const lines: string[] = [];
  for (const report of reports) {
    if (!report.title) continue;
    const metrics: string[] = [];
    for (const metric of report.metrics.slice(0, 3)) {
      metrics.push(`${metric.label}: ${metric.value}`);
    }
    const printed = metrics.join('، ');
    lines.push(printed ? `${report.title} — ${printed}` : report.title);
  }
  return lines.join(' | ');
}

/** Assemble the grounding block from the evidence and the numeric verdict. */
export function buildGrounding(
  evidence: readonly AssistantEvidence[],
  numericCheck: AssistantGrounding['numericCheck'],
): AssistantGrounding {
  return {
    status: groundingStatus(evidence.length, numericCheck),
    numericCheck,
    // Every data answer this assistant gives carries its evidence array; a
    // prose-only answer has nothing to cite and is not pretending to.
    citationCheck: evidence.length > 0 ? 'passed' : 'n/a',
    evidenceCount: evidence.length,
  };
}

function groundingStatus(
  evidenceCount: number,
  numericCheck: AssistantGrounding['numericCheck'],
): AssistantGrounding['status'] {
  if (evidenceCount === 0) return 'unverified';
  return numericCheck === 'failed' ? 'partial' : 'verified';
}
