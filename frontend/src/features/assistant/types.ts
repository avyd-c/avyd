import type { LucideIcon } from "lucide-react";

/**
 * Shapes for the business-owner AI assistant.
 *
 * `wire.ts` owns the HTTP side (what goes out, what comes back); this file owns
 * what a message *is*. Replies are read from `POST /assistant/message` and, when
 * the assistant service is unreachable, from the local `engine.ts` — both
 * produce exactly these shapes, so no card has to know which one answered.
 *
 * Conversations live on the server: a stored turn comes back as an
 * `AssistantTurn` and is narrowed into an `AssistantMessage` by
 * `conversation-draft.ts` before anything renders it.
 */

export type AssistantRole = "user" | "assistant";

/** One number inside a report card. */
export interface ReportMetric {
  label: string;
  value: string;
  /** Signed change against the previous period, e.g. «+۱۲٪». */
  delta?: string;
  tone?: "up" | "down" | "flat";
}

/**
 * A labelled bar inside a report card. `share` is the bar width 0-100 and is
 * always relative to the largest row of the same list, so the rows of one report
 * have to share a unit (counts, or money) for the bars to mean anything.
 */
export interface ReportRow {
  label: string;
  value: string;
  share: number;
}

export interface AssistantReport {
  title: string;
  /**
   * The measured window, in the backend's own words («امروز», an ISO range).
   * Absent on guide reports — a help answer measured nothing, so the card
   * prints no period line for it. Business reports still carry it.
   */
  period?: string;
  metrics: ReportMetric[];
  rows?: ReportRow[];
  footer?: string;
  /** ISO instant the card's numbers were computed, from `generatedAt` on the wire. */
  generatedAt?: string;
  /** True when the tool hit its row cap and the card shows a sample, not the whole range. */
  truncated?: boolean;
  /** Row count before truncation; present when `truncated` is true (W0-06). */
  totalRows?: number;
}

/**
 * One material of a recipe, already matched against the owner's inventory by
 * the server at propose time (`docs/05-api/assistant-tools.md` §3).
 *
 * The three derived numbers are all zero/empty when `matched` is false, and
 * `inventoryItemId` is `null` — never omitted, never `''` — so the card can
 * tell "no match" from "a match the server forgot to send" without guessing.
 */
export interface AssistantRecipeIngredient {
  name: string;
  qty: number;
  unit: string;
  matched: boolean;
  inventoryItemId: string | null;
  currentStock: number;
  baseUnit: string;
  unitPrice: number;
}

/**
 * The resolved recipe block on a proposed action, present iff the proposal
 * carried `args.recipe`.
 *
 * `suggested` is the server's own opinion; it seeds the master checkbox so the
 * owner starts from the assistant's recommendation rather than from a blank
 * form. Turning a row off is a decision, never a default.
 */
export interface AssistantRecipeBlock {
  suggested: boolean;
  reason: string;
  ingredients: AssistantRecipeIngredient[];
}

/**
 * One choice offered when a name the model used matched several owned rows
 * (#267 / backend #266). `id` is the resolved row's own UUID, but the backend
 * is reply-only for now: a client sends the `label` text back as the next
 * message, never the id.
 */
export interface AssistantClarificationOption {
  id: string;
  label: string;
  /** Where the row lives (menu / category) when two options share a name. */
  hint?: string;
}

/**
 * The question card returned instead of a tool result when resolution was
 * ambiguous. No tool ran and no proposal was stored: the clarification IS the
 * answer of that turn. `question` is the bubble's own text.
 */
export interface AssistantClarification {
  id: string;
  question: string;
  /** Two to five owned candidates, in the order the resolver found them. */
  options: AssistantClarificationOption[];
  /** ISO deadline (five minutes after the question); a stale choice is re-asked. */
  expiresAt: string;
}

/** One tool output an answer was built from, as `POST /assistant/message` reports it. */
export interface AssistantEvidence {
  /** `e1`, `e2`, … in the order the tools ran. */
  id: string;
  kind: "tool" | "document" | "computed";
  tool?: string;
  /** The resolved arguments the tool actually received (ids, not the model's names). */
  args?: Record<string, unknown>;
  /** The ISO window the tool was asked for, when it named one. */
  window?: { from: string; to: string };
  rowCount?: number;
  sourcePath?: string;
  chunkId?: string;
  /** Ids the tool output contained, so a reader can point at the rows. */
  sourceIds?: string[];
  generatedAt: string;
}

/**
 * The answer's self-check. `unverified` means nothing grounded the answer,
 * `partial` means a printed number could not be matched to a tool output, and
 * `verified` means every number came from one.
 */
export interface AssistantGrounding {
  status: "verified" | "partial" | "unverified";
  numericCheck: "passed" | "failed" | "n/a";
  citationCheck: "passed" | "failed" | "n/a";
  evidenceCount: number;
}

/** Risk levels of a confirmed write, from the locked wire contract §3.3. */
export type AssistantRisk = 1 | 2 | 3;

/**
 * A change the assistant wants to make through one of its tools. `changes` is a
 * before/after list so the owner sees exactly what will happen before
 * confirming — the assistant never edits anything silently.
 */
export interface ProposedAction {
  /** Client-local React key. Never sent to the server: that is `actionId`. */
  id: string;
  /**
   * The server's idempotency key for this exact proposal. Echoed on execute so
   * a reload or double click cannot apply the same change twice. Absent only on
   * an offline demo draft, which is never executable (`args: {}`).
   */
  actionId?: string;
  tool: string;
  title: string;
  description: string;
  changes: { label: string; from?: string; to: string }[];
  /**
   * Present only for `menu_item`, and only when the assistant proposed a
   * recipe. It is a *resolved* block, so the card can show the owner's current
   * stock and tick the boxes per material before echoing anything back.
   */
  recipe?: AssistantRecipeBlock;
  /**
   * The arguments to echo back on confirm, exactly as the assistant sent them.
   * The server re-validates them and never treats them as instructions, so the
   * client passes them through untouched.
   *
   * Empty (`{}`) when the proposal came from the local fallback engine, which
   * builds the preview only and knows nothing about real ids.
   */
  args: Record<string, unknown>;
  /** 1 low, 2 medium, 3 sensitive — level 3 also demands `confirmationText`. */
  risk: AssistantRisk;
  /** ISO deadline (five minutes after propose); the card disables confirm past it. */
  expiresAt?: string;
  /** Present only for risk 3; the owner must retype this exact phrase. */
  confirmationText?: string;
  status: "pending" | "applied" | "dismissed" | "failed";
}

export interface AssistantMessage {
  id: string;
  role: AssistantRole;
  text: string;
  report?: AssistantReport;
  action?: ProposedAction;
  /** Present instead of a report/action when a name matched several owned rows. */
  clarification?: AssistantClarification;
  /** The tool outputs this answer used, one entry per read tool (#267). */
  evidence?: AssistantEvidence[];
  /** The numeric/citation self-check beside the evidence. */
  grounding?: AssistantGrounding;
  /**
   * True when the bounded tool loop stopped at its cap or a tool result was
   * cut. Rendered as a non-alarming Persian notice, never as an error.
   */
  truncated?: boolean;
  /**
   * True only when the build-time `NEXT_PUBLIC_ASSISTANT_DEMO` flag is on and
   * the offline engine answered, whose numbers are fabricated — not the
   * owner's real data. Rendered as a «نسخه نمایشی» badge, never silently.
   */
  demo?: boolean;
  /**
   * Client-only: true when sending this user turn failed (network/server error
   * other than the offline fallback), so the bubble can offer a retry. Never
   * persisted or sent over the wire.
   */
  failed?: boolean;
}

/**
 * An action before the store gives it an id and a status.
 *
 * `args` is optional here — unlike on the stored action — because the offline
 * engine drafts a proposal without arguments. The wire always carries them, so a
 * reply from the assistant reaches the card with real arguments attached.
 */
export type ProposedActionDraft = Omit<
  ProposedAction,
  "id" | "status" | "args"
> & {
  args?: Record<string, unknown>;
};

/** One assistant turn: prose plus an optional report and proposed action. */
export type AssistantReply = Pick<
  AssistantMessage,
  | "text"
  | "report"
  | "clarification"
  | "evidence"
  | "grounding"
  | "truncated"
> & {
  action?: ProposedActionDraft;
  /** Set when the reply came from the offline fallback engine (see demo on AssistantMessage). */
  demo?: boolean;
};

/**
 * One stored turn as the conversation routes hand it back
 * (`docs/05-api/assistant-tools.md` §6), oldest first.
 *
 * `report` and `action` are `unknown` on purpose: they are whatever the model
 * wrote at the time, replayed out of the database, so the client narrows them
 * before rendering (`features/assistant/conversation-draft.ts`) instead of
 * trusting a payload no schema validated on the way back in.
 */
export interface AssistantTurn {
  role: AssistantRole;
  text: string;
  /** ISO-8601, never a `Date` and never epoch millis. */
  createdAt: string;
  report?: unknown;
  action?: unknown;
  /**
   * The owner's decision, stored beside the draft rather than inside it. Its
   * absence IS pending; a reloaded applied/dismissed turn must not re-offer a
   * confirmation button for a change that already happened (W0-07).
   * `executing` is an in-flight claim, not a decision: keep the action
   * confirmable, but a repeated execute gets `assistant.action_in_progress`
   * until the first write settles (#15).
   */
  actionStatus?: "executing" | "applied" | "dismissed";
  /**
   * The clarification card exactly as shown, persisted so a reloaded thread
   * re-offers the same choices with the same expiry (سند §۵). Narrowed by
   * `conversation-draft.ts` before rendering, like `report`/`action`.
   */
  clarification?: unknown;
  /** The evidence entries behind this answer, as shown. */
  evidence?: unknown;
  /** The grounding self-check of this answer, as shown. */
  grounding?: unknown;
  /** True when the answer was truncated (step cap or cut tool result). */
  truncated?: boolean;
}

/** A row of `GET /assistant/conversations`. `messageCount` counts stored turns. */
export interface AssistantConversationSummary {
  id: string;
  title: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

/** A summary plus its turns — `GET /assistant/conversations/:id` and the create route. */
export interface AssistantConversation extends AssistantConversationSummary {
  messages: AssistantTurn[];
}

/** A capability the assistant exposes in its tools rail. */
export interface AssistantTool {
  id: string;
  name: string;
  description: string;
  icon: LucideIcon;
  /** Tailwind text colour, so the rail reuses existing shades instead of tokens. */
  tone: "blue" | "orange" | "green" | "indigo";
  /** Prefills the composer — the owner can edit before sending. */
  prompt: string;
}

export interface RecentReport {
  id: string;
  title: string;
  period: string;
  icon: LucideIcon;
  /** Prefills the composer with a request that routes back to this report. */
  prompt: string;
}