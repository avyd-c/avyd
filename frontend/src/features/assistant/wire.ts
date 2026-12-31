import type { ApiResponse } from "@/types/api";
import type {
  AssistantConversation,
  AssistantConversationSummary,
  AssistantReply,
  AssistantRole,
  AssistantTurn,
  ProposedActionDraft,
} from "./types";

/**
 * The HTTP wire for the assistant backend.
 *
 * `types.ts` owns what a message *is* (it is already the final shape the
 * cards render); this file owns what goes over the network. They are kept
 * separate so the UI types never drift into transport types: everything below
 * either reuses `types.ts` or adds exactly one field to it.
 *
 * The locked contract is `docs/05-api/assistant-tools.md` — when this file and
 * that document disagree, the document wins.
 *
 * Six endpoints, all JSON (never multipart), all authenticated:
 *   POST   /assistant/message                  { prompt, history?, conversationId? }
 *   POST   /assistant/execute                  { tool, args, confirmation, conversationId?,
 *                                               actionId, confirmationText? }
 *   GET    /assistant/conversations            ?page&limit
 *   POST   /assistant/conversations            (no body)
 *   GET    /assistant/conversations/:id
 *   DELETE /assistant/conversations/:id
 *
 * The execute body is built by `buildExecuteBody` below — the only place that
 * writes `confirmation: true`, an `actionId` and a risk-3 `confirmationText`.
 *
 * Named `*_TOOL_IDS` rather than `*_TOOLS` because `catalog.ts` already
 * exports `ASSISTANT_TOOLS` for the rail (icons, tones, prompt seeds).
 */

/** Mirrors `ASSISTANT_PROMPT_MAX_LENGTH` in the backend DTO. */
export const ASSISTANT_PROMPT_MAX_LENGTH = 2000;
/** Mirrors `ASSISTANT_HISTORY_MAX_TURNS` in the backend DTO. */
export const ASSISTANT_HISTORY_MAX_TURNS = 20;
/** Mirrors `ASSISTANT_HISTORY_TEXT_MAX_LENGTH` in the backend DTO. */
export const ASSISTANT_HISTORY_TEXT_MAX_LENGTH = 4000;

/** `results.paginated` page size for the conversation picker. */
export const ASSISTANT_CONVERSATIONS_PAGE_SIZE = 50;

/**
 * Every tool, in the order `ASSISTANT_TOOLS` declares them in
 * `execute-assistant.dto.ts`: the reads answer inside `/assistant/message`;
 * the executable ones are the only ones `/assistant/execute` will run.
 */
export const ASSISTANT_TOOL_IDS = [
  "sales_report",
  "stock_audit",
  "customer_insight",
  "inventory_search",
  "recipe_lookup",
  "theme_suggest",
  "menu_engineering",
  "list_menus",
  "find_menu_items",
  "orders_overview",
  "order_lookup",
  "tables_overview",
  "reservations_overview",
  "purchase_overview",
  "stock_proposal_suggest",
  "stock_proposal_list",
  "reports_overview",
  "expense_report",
  "shift_report",
  "cash_register_report",
  "ratings_insight",
  "complaint_insight",
  "debt_report",
  "employee_list",
  "subscription_status",
  "daily_briefing",
  "app_help",
  "capability_lookup",
  "price_update",
  "menu_item",
  "menu_create",
  "category_create",
  "theme_apply",
  "inventory_create",
  "stock_in",
  "stock_adjust",
  "item_update",
  "menu_update",
  "category_update",
  "recipe_upsert",
  "order_status",
  "table_create",
  "table_update",
  "reservation_create",
  "reservation_move",
  "purchase_order_create",
  "purchase_order_approve",
  "purchase_receive",
  "cash_register_create",
  "cash_register_update",
  "shift_start",
  "shift_end",
  "expense_create",
  "expense_update",
  "complaint_reply",
  "rating_visibility",
  "employee_register_assign",
  "debt_settle",
] as const;
export type AssistantToolId = (typeof ASSISTANT_TOOL_IDS)[number];

/**
 * The eight write tools `/assistant/execute` accepts, same relative order. A
 * read tool named on that route is `400 assistant.invalid_tool`.
 */
export const ASSISTANT_EXECUTABLE_TOOL_IDS = [
  "price_update",
  "menu_item",
  "menu_create",
  "category_create",
  "theme_apply",
  "inventory_create",
  "stock_in",
  "stock_adjust",
  "item_update",
  "menu_update",
  "category_update",
  "recipe_upsert",
  "order_status",
  "table_create",
  "table_update",
  "reservation_create",
  "reservation_move",
  "purchase_order_create",
  "purchase_order_approve",
  "purchase_receive",
  "cash_register_create",
  "cash_register_update",
  "shift_start",
  "shift_end",
  "expense_create",
  "expense_update",
  "complaint_reply",
  "rating_visibility",
  "employee_register_assign",
  "debt_settle",
] as const;
export type AssistantExecutableToolId =
  (typeof ASSISTANT_EXECUTABLE_TOOL_IDS)[number];

/** One replayed turn, oldest first. `text` is not OpenAI's `content`. */
export interface AssistantHistoryTurn {
  role: AssistantRole;
  text: string;
}

export interface MessageAssistantRequest {
  prompt: string;
  /** Omit rather than send `[]`. The server keeps the newest turns. */
  history?: AssistantHistoryTurn[];
  /**
   * Omitted while there is no conversation yet: the server opens one and
   * returns its id on the reply. Never sent as `null` or `''`.
   */
  conversationId?: string;
  /**
   * The owner's pick on a clarification card (سند §۵): the server resumes the
   * interrupted call with exactly this resolved row — the label text in
   * `prompt` alone never decides it.
   */
  clarification?: { id: string; optionId: string };
}

/** Upstream token counts, re-mapped to camelCase like the rest of the wire. */
export interface AssistantUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

/**
 * A proposal plus the arguments that will be executed. `args` is the exact
 * object to echo back on confirm — the server re-validates it, so it is never
 * a client-authored instruction.
 */
export type AssistantWireAction = Omit<
  ProposedActionDraft,
  "actionId" | "expiresAt"
> & {
  /** The server always stamps these; a demo draft never reaches the wire. */
  actionId: string;
  expiresAt: string;
  args: Record<string, unknown>;
};

/**
 * `data` of `POST /assistant/message`. `AssistantReply` already covers
 * `text` / `report` / `action` and the additive #266 fields
 * (`clarification` / `evidence` / `grounding` / `truncated`); only `args` on the
 * action and the metadata keys are new, so this stays assignable to
 * `AssistantReply`.
 */
export type MessageAssistantResponse = Omit<AssistantReply, "action"> & {
  action?: AssistantWireAction;
  /** Upstream model id, e.g. "gpt-4o-mini". Metadata only. */
  model?: string;
  usage?: AssistantUsage;
  /** Always a string; a new id when the request opened the conversation. */
  conversationId?: string;
};

/**
 * The execute-direction `recipe` — the shape the client sends back after the
 * owner has ticked the boxes (contract §2b). It is NOT the propose shape the
 * model wrote: `create` replaces `suggested`, and every material carries either
 * an `inventoryItemId` or a `createIfMissing`, never both.
 */
export interface AssistantExecuteRecipeIngredient {
  name: string;
  qty: number;
  unit: string;
  /** Present IFF the material resolved to one of the owner's inventory items. */
  inventoryItemId?: string;
  /** Present only when `inventoryItemId` is absent; `false` is a 400, not a skip. */
  createIfMissing?: boolean;
}

export interface AssistantExecuteRecipe {
  create: boolean;
  ingredients: AssistantExecuteRecipeIngredient[];
}

export interface ExecuteAssistantRequest {
  tool: AssistantExecutableToolId;
  args: Record<string, unknown>;
  /** Must be `true`; `false` is a 400, not a silent no-op. */
  confirmation: boolean;
  /** Omitted while there is no conversation yet; see `MessageAssistantRequest`. */
  conversationId?: string;
  /** The server proposal's idempotency key — never the card's React key. */
  actionId: string;
  /** Mandatory for risk 3: the exact phrase the server put in the draft. */
  confirmationText?: string;
}

/**
 * Everything the thunk needs to build one execute body. `risk` is client-side
 * only — it decides whether `confirmationText` may be sent and is NOT part of
 * the request body (the backend DTO is strict `forbidNonWhitelisted`).
 */
export interface ExecuteBodyInput
  extends Omit<ExecuteAssistantRequest, "confirmation" | "conversationId"> {
  risk: 1 | 2 | 3;
  conversationId?: string;
}

/**
 * The exact `POST /assistant/execute` body (contract §3.2), as a pure function
 * so the binding fields are spec-able without a store or a network.
 *
 * `confirmation` is always `true` — a caller cannot confirm without it. A
 * `confirmationText` is echoed only for a risk-3 proposal that actually carried
 * one; sending it on a lower-risk action (or an empty phrase) is a 400 waiting
 * to happen. `conversationId` is omitted while no thread is open.
 */
export function buildExecuteBody(
  input: ExecuteBodyInput
): ExecuteAssistantRequest {
  return {
    tool: input.tool,
    args: input.args,
    confirmation: true,
    ...(input.conversationId
      ? { conversationId: input.conversationId }
      : {}),
    actionId: input.actionId,
    ...(input.risk === 3 && input.confirmationText
      ? { confirmationText: input.confirmationText }
      : {}),
  };
}

/**
 * `data` of `POST /assistant/execute`. The envelope's own `message` carries the
 * same server-rendered string, so reading either one gives the same text.
 */
export interface ExecuteAssistantResponse {
  ok: boolean;
  message: string;
  /** Always a string; a new id when the request opened the conversation. */
  conversationId?: string;
  /** Present only on a replay: the same success, no second write or toast. */
  replayed?: boolean;
  /** Trace ids, absent on a replay. */
  requestId?: string;
  auditId?: string;
  /** What a post-write re-read proved; absent on a replay. */
  result?: {
    tool: string;
    verifiedAt: string;
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
  };
  /** Present when part of a multi-step write failed after other parts stood. */
  partial?: { step: string; itemId?: string };
}

// -------------------------------------------------------------- conversations

/** The three names the backend DTO uses, so a shape can be traced one way. */
export type AssistantConversationSummaryResponse =
  AssistantConversationSummary;
export type AssistantConversationResponse = AssistantConversation;
export type AssistantTurnResponse = AssistantTurn;

export type MessageAssistantEnvelope = ApiResponse<MessageAssistantResponse>;
export type ExecuteAssistantEnvelope = ApiResponse<ExecuteAssistantResponse>;
export type AssistantConversationListEnvelope =
  ApiResponse<AssistantConversationSummaryResponse[]>;
export type AssistantConversationEnvelope =
  ApiResponse<AssistantConversationResponse>;
export type DeleteAssistantConversationEnvelope = ApiResponse<{
  deleted: boolean;
}>;