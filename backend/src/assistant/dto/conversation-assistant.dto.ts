import { PaginationQueryDto } from 'src/common/dto/pagination.dto';
import { ASSISTANT_ROLES, type AssistantRole } from './message-assistant.dto';

/**
 * Re-exported, not redeclared.
 *
 * The two roles are one list for the whole feature and
 * `message-assistant.dto.ts` already owns it. A second `const` here would be a
 * second source of truth, and a client that validated a history turn against
 * this file's copy would silently disagree with the DTO that actually checks it.
 */
export { ASSISTANT_ROLES };
export type { AssistantRole };

/**
 * `GET /assistant/conversations?page=&limit=` — the owner's threads, newest
 * first.
 *
 * Paging and nothing else: `PaginationQueryDto` owns `page` / `limit` (both
 * `@Type(() => Number)`, `limit` capped at 100) plus the `pageNumber` /
 * `pageSize` getters the controller hands to `results.paginated`. There is no
 * filter here — a thread list an owner cannot narrow is still small, and every
 * filter added is a bound the list query has to enforce.
 */
export class ListConversationsQueryDto extends PaginationQueryDto {}

/**
 * One stored turn of a conversation.
 *
 * `report` and `action` are `unknown` on purpose: they are the assistant's own
 * already-built JSON, echoed back verbatim, and `assistant-tools.ts` owns their
 * shape. A stored turn must render exactly what the owner saw when it was
 * produced, so a widening of the report or the draft reaches the conversation
 * history without rewriting stored documents.
 */
export interface AssistantTurnResponse {
  role: AssistantRole;
  text: string;
  /** ISO-8601 (`2026-02-14T08:31:05.000Z`), never a `Date` instance. */
  createdAt: string;
  /** Present on an assistant turn that attached a report card. */
  report?: unknown;
  /** Present on an assistant turn that attached a confirmation draft. */
  action?: unknown;
  /**
   * The owner's decision on `action`, absent while it is still undecided.
   *
   * Stored beside the draft rather than inside it: the draft as proposed
   * carries no outcome, because the owner decides after it was sent. Without
   * this field a reloaded conversation re-offers «تأیید و اجرا» for a change
   * that was already applied — which is how an owner double-prices their menu.
   */
  actionStatus?: AssistantActionStatus;
  /**
   * The clarification card exactly as shown (سند §۵): persisted so a reloaded
   * thread re-offers the same choices with the same expiry, instead of losing
   * the buttons and keeping only the question text.
   */
  clarification?: unknown;
  /** The evidence entries behind this answer, as shown (سند §۴). */
  evidence?: unknown;
  /** The grounding self-check of this answer, as shown. */
  grounding?: unknown;
  /** True when the tool loop stopped at its cap or a result was cut. */
  truncated?: boolean;
}

/**
 * The lifecycle of a proposed change. Mirrors the frontend's
 * `AssistantTurn.actionStatus`. There is no `pending` member: absence of this
 * field IS pending, so an undecided draft is stored exactly as it was proposed.
 *
 * `executing` is the claim phase: the owner accepted the proposal and one
 * write is in flight, but nothing has been committed yet. It becomes `applied`
 * only after the write succeeds; a failed write returns it to absence.
 */
export const ASSISTANT_ACTION_STATUSES = [
  'executing',
  'applied',
  'dismissed',
] as const;

export type AssistantActionStatus = (typeof ASSISTANT_ACTION_STATUSES)[number];

/**
 * A conversation as it appears in the list.
 *
 * `messageCount` counts stored turns, not exchanges: one question and one
 * answer are two, so it is always even for a healthy thread and a client must
 * not divide by two to render "n messages".
 */
export interface AssistantConversationSummaryResponse {
  id: string;
  title: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

/** `GET /assistant/conversations/:id` — one thread with all of its turns. */
export interface AssistantConversationResponse
  extends AssistantConversationSummaryResponse {
  /** Oldest turn first — the order the next `/message` call replays them in. */
  messages: AssistantTurnResponse[];
}

/** `POST /assistant/conversations` — the thread that was opened. */
export interface CreateAssistantConversationResponse {
  id: string;
  title: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * `DELETE /assistant/conversations/:id`.
 *
 * A literal `true` rather than a count: delete is not a partial operation, and a
 * client that renders "3 deleted" from a soft delete would be lying about it.
 */
export interface DeleteAssistantConversationResponse {
  deleted: true;
}
