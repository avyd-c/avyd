import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { I18nService } from 'nestjs-i18n';
import type {
  AuditAction,
  AuditTarget,
} from 'src/audit/dto/list-audit-logs.dto';
import { AuditService } from 'src/audit/services/audit.service';
import { InventoryService } from 'src/inventory/services/inventory.service';
import { RecipeService } from 'src/inventory/services/recipe.service';
import { OrderService } from 'src/order/services/order.service';
import {
  ItemRepository,
  PopulatedItem,
} from 'src/menu/services/item.repository';
import { MenuRepository } from 'src/menu/services/menu.repository';
import type { MenuResponse } from 'src/menu/services/menu.repository';
import { MenuService, type RepricedItem } from 'src/menu/services/menu.service';
import { DEFAULT_MENU_THEME, type MenuThemeId } from 'src/menu/menu-themes';
import { PlanLimitsService } from 'src/subscription/services/plan-limits.service';
import { PlanLimitExceededException } from 'src/subscription/exceptions/plan-limit-exceeded.exception';
import { ReportsService } from 'src/reports/reports.service';
import {
  addLocalDays,
  localDayKey,
  startOfLocalDay,
} from 'src/reports/reports.breakdowns';
import type { MenuEngineeringRow } from 'src/reports/menu-engineering';
import { MessageAssistantDto } from '../dto/message-assistant.dto';
import {
  AssistantExecutableToolName,
  AssistantToolName,
  ExecuteAssistantDto,
} from '../dto/execute-assistant.dto';
import {
  AssistantAmbiguousTargetError,
  buildClarification,
  type AssistantClarification,
  type AssistantClarificationOption,
} from '../clarification/assistant-clarification';
import {
  ASSISTANT_EVIDENCE_MAX,
  buildEvidence,
  buildGrounding,
  checkNumericClaims,
  collectSourceIds,
  groundedFallback,
  type AssistantEvidence,
  type AssistantGrounding,
} from '../grounding/assistant-grounding';
import {
  buildMemoryContext,
  emptyMemory,
  memoryEntitiesFromArgs,
  memoryNumbersFromMetrics,
  type AssistantMemory,
  type AssistantMemoryEntity,
  type AssistantMemoryUpdate,
} from '../memory/assistant-memory';
import { AssistantContextService } from './assistant-context.service';
import {
  AssistantConversationService,
  type AssistantProposalBinding,
} from './assistant-conversation.service';
import {
  ASSISTANT_CONFIRMATION_TEXT,
  ASSISTANT_LOOP_TIMEOUT_NOTE,
  ASSISTANT_LOOP_TRUNCATED_NOTE,
  ASSISTANT_MAX_STEPS_CEILING,
  ASSISTANT_MAX_STEPS_DEFAULT,
  ASSISTANT_SYSTEM_PROMPT,
  ASSISTANT_TOOL_HANDLERS,
  ASSISTANT_TOOL_RESULT_MAX_CHARS,
  ASSISTANT_UPSTREAM_TOOLS,
  AssistantActionDraft,
  AssistantActionProposal,
  AssistantDraftRecipe,
  AssistantReadToolName,
  AssistantReport,
  AssistantUsage,
  asId,
  asNumber,
  asText,
  buildCategoryCreateAction,
  buildCustomerInsight,
  buildInventoryCreateAction,
  buildInventorySearchReport,
  buildMenuCreateAction,
  buildMenuEngineeringReport,
  buildMenuItemAction,
  buildPriceAction,
  buildRecipeLookupReport,
  buildSalesReport,
  buildStockAdjustAction,
  buildStockInAction,
  buildStockReport,
  buildThemeApplyAction,
  buildThemeSuggestionReport,
  buildUpstreamMessages,
  canonicalArgsHash,
  canonicalRecipeHash,
  customerInsightInputFromReport,
  INVENTORY_SEARCH_ROW_LIMIT,
  isExecutableAssistantTool,
  parseToolCall,
  readUpstreamReply,
  recipeTriples,
  salesReportInputFromOverview,
  stockReportInputFromOverview,
  validateExecuteArgs,
  type UpstreamMessage,
  type UpstreamToolCall,
  type UpstreamToolRequest,
} from './assistant-tools';

/** `data` of `POST /assistant/message`. */
export interface AssistantMessageResponse {
  /**
   * The stored thread this turn joined — always a string.
   *
   * The request may omit `conversationId`; the service then opens a thread and
   * hands its id back, so a client never has to create one to ask a question.
   */
  conversationId: string;
  text: string;
  report?: AssistantReport;
  action?: AssistantActionDraft;
  /**
   * Additive (#266): present instead of a report/action when a name matched
   * several owned rows. Nothing ran and nothing was proposed; the owner picks
   * one option and asks again with its exact name.
   *
   * Live reply only: the turn table has no clarification column, so a reload
   * keeps the question text but not the options. Persisting them needs the
   * `AssistantPendingIntent` table, which this slice does not own.
   */
  clarification?: AssistantClarification;
  /**
   * Additive (#266): the tool outputs this answer used, one entry per read
   * tool. `sourceIds` names the rows the output contained.
   */
  evidence?: AssistantEvidence[];
  /** Additive (#266): the numeric/citation self-check of the answer. */
  grounding?: AssistantGrounding;
  /**
   * Additive (#266): true when the bounded loop stopped at its step cap or a
   * tool result was cut. The text carries a Persian note for the step cap; a
   * truncated report already says so in its footer.
   */
  truncated?: boolean;
  model?: string;
  usage?: AssistantUsage;
}

/** `data` of `POST /assistant/execute`. */
export interface ExecuteAssistantResult {
  ok: boolean;
  message: string;
  /** The stored thread the applied action was recorded on. */
  conversationId: string;
  /** Per-call trace, present on a fresh execution; absent on a replay. */
  requestId?: string;
  /** Id of the first AuditLog row written for this execution. */
  auditId?: string;
  /** What the post-write re-read proved, present on a fresh execution. */
  result?: {
    tool: string;
    verifiedAt: string;
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
  };
  /** Present only when part of a write failed after other parts stood. */
  partial?: { step: string; itemId?: string };
  /**
   * Set only when this exact proposal had already been claimed: the answer is
   * the same success, but no write and no new turn happened (W0-03). The trace
   * fields above are absent then, never `null`.
   */
  replayed?: boolean;
}

/** An `InventoryItem` row as far as the pantry tools read it. */
interface StockRow {
  name?: unknown;
  currentStock?: unknown;
  baseUnit?: unknown;
  minStock?: unknown;
  _id?: unknown;
}

/** One ingredient as the model proposed it (§2a). */
interface ProposedIngredient {
  name: string;
  qty: number;
  unit: string;
}

/** One ingredient as the client echoed it back (§2b). */
interface ExecuteIngredient {
  name: string;
  qty: number;
  unit: string;
  inventoryItemId?: string;
  createIfMissing?: boolean;
}

/** The `recipe` sub-object as the model wrote it (§2a). */
interface ProposedRecipe {
  suggested: boolean;
  reason: string;
  ingredients: ProposedIngredient[];
}

/** The `recipe` sub-object the client echoes back (§2b). */
interface ExecuteRecipe {
  create: boolean;
  ingredients: ExecuteIngredient[];
}

/**
 * One audit row still to be appended, before the per-call ids are known.
 *
 * The action codes are opaque wire values, composed from a prefix so the i18n
 * catalogue spec does not demand a translation for each dotted tool name.
 */
interface WriteAudit {
  action: AuditAction;
  targetType: AuditTarget;
  targetId: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

const AUDIT_ASSISTANT_PREFIX = 'assistant';
const assistantAuditAction = (tool: string): AuditAction =>
  `${AUDIT_ASSISTANT_PREFIX}.${tool}` as AuditAction;

/**
 * What one write tool returns before the thread it was applied on is known.
 *
 * `execute` adds `conversationId`, the per-call ids and the audit ids on the
 * way out, so the write methods never have to know which thread was used.
 */
interface WriteResult {
  ok: boolean;
  message: string;
  audits: WriteAudit[];
  /** ISO timestamp of the post-write proof, on success AND on a partial. */
  verifiedAt: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  partial?: { step: string; itemId?: string };
  /**
   * Set when a write committed but a later proof failed. The claim must stay
   * applied and the audits must still be written; only the 500 is surfaced.
   */
  failedAfterCommit?: string;
}

/**
 * A stored timestamp as milliseconds, or `NaN` when it is not one.
 *
 * `createdAt` is a `Date` on a stored row and an ISO string once a row has
 * been through `JSON.stringify`; a legacy row may carry nothing at all.
 * Anything unreadable lands on `NaN` and the row is skipped, never dated to
 * the epoch.
 */
function epochOf(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string' || typeof value === 'number') {
    return Date.parse(String(value));
  }
  return Number.NaN;
}

/** The ingredients of either recipe shape, without assuming the shape exists. */
function recipeIngredientsOf(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  return (value as Record<string, unknown>).ingredients;
}

function tripleKey({
  name,
  qty,
  unit,
}: {
  name: string;
  qty: number;
  unit: string;
}): string {
  // JSON, not `|`: a Persian ingredient name may itself contain a pipe.
  return JSON.stringify([name, qty, unit]);
}

const DEFAULT_BASE_URL = 'https://api.gapgpt.app/v1';
const DEFAULT_MODEL = 'gapgpt-agent';
const DEFAULT_TIMEOUT_MS = 30_000;

const DEFAULT_SALES_DAYS = 7;
const DEFAULT_CUSTOMER_DAYS = 30;
/** Menu engineering is a monthly read: the reports clamp caps it at 30. */
const DEFAULT_MENU_ENGINEERING_DAYS = 30;

/**
 * Targets one confirmation resolves, previews and applies.
 *
 * Resolution stops here (#22): a huge category or a broad query costs a card's
 * worth of populated item reads, never one read per matching item.
 */
const MAX_ACTION_CHANGES = 20;

/**
 * Menus walked when resolving a `categoryId` to the owner who has it.
 *
 * There is no owner-scoped "find category" query in the menu module, so the
 * category is looked up by walking the owner's own menus and checking the tree
 * each one returns. Bounded, and only reached when the assistant proposes a
 * `menu_item`.
 */
const MAX_MENUS_SCANNED = 25;

/**
 * Rows per pantry page. W0-06 removed the old 100-row cap: the pantry is now
 * walked to its end, one 500-row page at a time, so a card can never claim to
 * cover a window it only sampled.
 */
const PANTRY_SCAN_LIMIT = 500;

/** Rows read per page when walking the whole pantry in `resolveProposedIngredients`. */
const PANTRY_PAGE_SIZE = 500;

/**
 * Words that pick a theme out of what the owner wrote.
 *
 * The model passes the cuisine or the style as free text and the card has to
 * name one of the menu themes, so the choice is a keyword read rather than a
 * second AI call. A `MENU_THEMES` id anywhere in the text wins outright.
 */
const THEME_KEYWORDS: { theme: MenuThemeId; words: readonly string[] }[] = [
  { theme: 'midnight', words: ['midnight', 'تیره', 'لوکس', 'کافه', 'مدرن'] },
  { theme: 'garden', words: ['garden', 'سبز', 'گیاهی', 'اورگانیک', 'باغ'] },
  {
    theme: 'classic',
    words: ['classic', 'کلاسیک', 'سنتی', 'خانوادگی', 'رستوران'],
  },
  { theme: 'ocean', words: ['ocean', 'آبی', 'دریا', 'اقیانوس', 'ماهی'] },
  { theme: 'blossom', words: ['blossom', 'صورتی', 'گل', 'شکوفه', 'دسر'] },
  { theme: 'sunset', words: ['sunset', 'نارنجی', 'غروب', 'برگر', 'فست‌فود'] },
];

@Injectable()
export class AssistantService {
  private readonly logger = new Logger(AssistantService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly i18n: I18nService,
    private readonly orderService: OrderService,
    private readonly inventoryService: InventoryService,
    private readonly itemRepository: ItemRepository,
    private readonly menuRepository: MenuRepository,
    private readonly planLimits: PlanLimitsService,
    // Appended after the seven above, in the order the tools need them:
    // every turn is stored, the menu writes go through the menu module's own
    // business rules, and the recipe write goes through the recipe module's.
    private readonly conversationService: AssistantConversationService,
    private readonly menuService: MenuService,
    private readonly recipeService: RecipeService,
    // Appended last. Read-through context snapshot (#178): warmed on every
    // question, consumed by the read tools. Optional so older manual
    // constructions keep working; the warm call no-ops without it.
    @Optional() private readonly contextService?: AssistantContextService,
    // Appended last so the ten-argument manual constructions keep working.
    // In the app, AssistantModule imports AuditModule and DI always supplies
    // it: every confirmed write must leave a trace row.
    @Optional() private readonly auditService?: AuditService,
    // W0-05: the three analytics cards read through ReportsService, the same
    // numbers the dashboard reports. Appended last so older manual
    // constructions keep their argument positions; AssistantModule imports
    // ReportsModule, so DI always supplies it in the app.
    private readonly reportsService: ReportsService = undefined as never,
  ) {}

  // ------------------------------------------------------------------ message

  /**
   * One question, one reply — stored.
   *
   * The reply takes one of three shapes, decided by what the model asked for:
   *
   * - no tool call → the model's own prose;
   * - a read tool → a report computed here from this owner's rows;
   * - a write tool → an action draft. Never the change itself.
   *
   * The write path is the reason this method exists separately from
   * `execute`: a model that calls `price_update` has proposed, and the owner's
   * `POST /assistant/execute` is the only thing that writes.
   *
   * Both halves of the exchange are stored on one thread, whose id always
   * comes back: a request that omits `conversationId` opens one, so a client
   * can ask a question and keep the transcript without a second round trip.
   */
  async message(
    userId: string,
    dto: MessageAssistantDto,
  ): Promise<AssistantMessageResponse> {
    // W0-09: check the request is answerable BEFORE charging. An owner with no
    // AI key configured gets a 503, not a spent quota unit for a service that
    // was never going to run. The charge still precedes the vendor call.
    const settings = this.readSettings();
    if (!settings.apiKey) {
      throw new ServiceUnavailableException('assistant.ai_not_configured');
    }
    try {
      return await this.answer(userId, dto, settings);
    } catch (error) {
      // A vendor outage is the server's failure, not a service rendered: give
      // the charge back. Validation errors (4xx) keep their charge.
      if (this.shouldRefundQuota(error)) await this.refundQuota(userId);
      throw error;
    }
  }

  /**
   * The charged half of `message`: storage, the bounded model/tool loop, one
   * answer.
   *
   * The loop stops on the step cap, on the answer's time budget, or when the
   * model repeats the exact call it just made. Only the first two set
   * `truncated`: a repeat means the model is stuck, not that a bound was hit.
   */
  private async answer(
    userId: string,
    dto: MessageAssistantDto,
    settings: ReturnType<AssistantService['readSettings']>,
  ): Promise<AssistantMessageResponse> {
    // W0-14: the snapshot is no longer warmed on every question. It holds
    // names only, and the one tool that can use it (menu_item's shelf label)
    // reads it on demand; every price and every number comes from live rows.

    const conversation = await this.conversationService.ensure(
      userId,
      dto.conversationId,
    );
    // Charge only after the conversation is proven to belong to this owner
    // (#579): an invalid/foreign conversationId must not spend quota.
    await this.planLimits.consumeAiQuota(userId);
    // #265: memory is read before the new turn is appended, so the prompt
    // describes earlier turns only. A failed read degrades to no memory; the
    // question still runs.
    const memory = await this.readMemory(userId, conversation.id);
    await this.conversationService.appendTurn(userId, conversation.id, {
      role: 'user',
      text: dto.prompt,
    });

    const messages = this.initialMessages(dto, memory);
    const maxSteps = this.maxSteps();
    // ONE budget for the whole answer, not one per upstream call: a loop of
    // three calls must still finish inside the proxy's read timeout. Each call
    // gets only what is left, and no call starts once it is spent.
    const deadline = Date.now() + settings.timeoutMs;
    const draft: AssistantMessageResponse = {
      conversationId: conversation.id,
      text: '',
    };
    const evidence: AssistantEvidence[] = [];
    const reports: AssistantReport[] = [];
    const entities: AssistantMemoryEntity[] = [];
    let lastIntent: AssistantToolName | undefined;
    // The exact call already executed. A model that repeats it verbatim cannot
    // learn anything new from running it again, so the loop stops instead of
    // spending the rest of the budget on the same read. This is not the step
    // cap: `truncated` stays unset when a repeat stops the loop.
    let lastSignature: string | null = null;
    let toolSteps = 0;
    // Unique fallback ids for providers that send no tool-call id: the request
    // and its result must still pair across the whole answer, not per reply.
    let callSeq = 0;
    // Two different reasons to stop early, kept apart because only the step cap
    // may claim "the tool loop was capped": a clipped card or a cut tool result
    // also sets `truncated`, but the answer is not missing steps.
    let capReached = false;
    let budgetSpent = false;
    let truncated = false;

    while (true) {
      if (toolSteps >= maxSteps) {
        // The cap was reached on a turn that still wanted another tool: stop
        // here and say so rather than looping or claiming a complete answer.
        capReached = true;
        truncated = true;
        break;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        // The vendor budget is gone: another call could only be aborted by the
        // proxy mid-flight, so the owner gets what was gathered so far.
        budgetSpent = true;
        truncated = true;
        break;
      }
      const reply = readUpstreamReply(
        await this.callUpstream(settings, messages, remaining),
      );
      if (reply.model) draft.model = reply.model;
      if (reply.usage) draft.usage = reply.usage;
      if (reply.text) draft.text = reply.text;

      const calls: UpstreamToolCall[] = [];
      if (reply.toolCalls?.length) calls.push(...reply.toolCalls);
      else if (reply.toolCall) calls.push(reply.toolCall);
      if (calls.length === 0) {
        // An empty answer is a broken upstream only when nothing was attached
        // either: after a read, the card itself is a renderable answer and the
        // report title below is its text.
        if (!draft.text && reports.length === 0) {
          throw new BadGatewayException('assistant.ai_upstream_error');
        }
        break;
      }

      const executed: { call: UpstreamToolCall; content: string }[] = [];
      let stop = false;
      for (const call of calls) {
        if (toolSteps >= maxSteps) {
          capReached = true;
          truncated = true;
          stop = true;
          break;
        }
        const { tool, args: proposedArgs } = parseToolCall(call);
        const signature = JSON.stringify([tool, proposedArgs]);
        if (signature === lastSignature) {
          stop = true;
          break;
        }
        lastSignature = signature;

        let resolvedArgs: Record<string, unknown> = proposedArgs;
        let outcome: Awaited<ReturnType<AssistantService['runTool']>>;
        try {
          // W0-11: names are resolved to this owner's ids before any tool
          // runs, so the draft carries ids the confirmation can bind to.
          resolvedArgs = await this.resolveNames(userId, tool, proposedArgs);
          outcome = await this.runTool(userId, tool, resolvedArgs);
        } catch (error) {
          if (error instanceof AssistantAmbiguousTargetError) {
            // #266: the clarification IS the answer. No report, no proposal,
            // no write; the owner picks an option and asks again with it.
            draft.report = undefined;
            draft.action = undefined;
            draft.text = this.i18n.t('assistant.ambiguous_target');
            draft.clarification = buildClarification(error.matches, draft.text);
            this.finalizeEvidence(draft, evidence, reports);
            await this.storeAssistantTurn(userId, conversation.id, draft, {
              lastIntent: tool,
            });
            return draft;
          }
          // W0-13: a tool the owner's plan does not enable is one unavailable
          // capability, not a failed question. Answer in prose, keep the thread.
          if (!(error instanceof PlanLimitExceededException)) throw error;
          draft.report = undefined;
          draft.text = this.i18n.t('assistant.tool_not_available_on_plan');
          this.finalizeEvidence(draft, evidence, reports);
          await this.storeAssistantTurn(userId, conversation.id, draft, {
            lastIntent: tool,
          });
          return draft;
        }

        lastIntent = tool;
        entities.push(...memoryEntitiesFromArgs(proposedArgs, resolvedArgs));

        if (outcome.kind === 'write') {
          // #266: a write inside the loop only ever proposes. It ends the loop:
          // the owner has one decision to make, not a second question to ask.
          draft.action = { ...outcome.action, actionId: randomUUID() };
          draft.report = undefined;
          draft.text = draft.text || outcome.action.title;
          this.finalizeEvidence(draft, evidence, reports);
          await this.storeAssistantTurn(userId, conversation.id, draft, {
            lastIntent,
            entities,
          });
          return draft;
        }

        reports.push(outcome.report);
        if (outcome.report.truncated) truncated = true;
        const result = this.toolResultContent(outcome.report);
        if (result.truncated) truncated = true;
        if (evidence.length < ASSISTANT_EVIDENCE_MAX) {
          evidence.push(
            buildEvidence({
              index: evidence.length,
              tool,
              args: resolvedArgs,
              sourceIds: outcome.sourceIds,
              rowCount:
                outcome.report.totalRows ?? outcome.report.rows?.length ?? 0,
              window: this.evidenceWindow(resolvedArgs),
            }),
          );
        }
        executed.push({ call, content: result.content });
        toolSteps++;
      }

      if (executed.length > 0) {
        const requests = executed.map(({ call }) =>
          this.toolRequest(call, callSeq++),
        );
        messages.push({
          role: 'assistant',
          content: '',
          tool_calls: requests,
        });
        for (const [index, { content }] of executed.entries()) {
          messages.push({
            role: 'tool',
            content,
            tool_call_id: requests[index].id,
          });
        }
      }
      if (stop) break;
    }

    if (reports.length > 0) {
      // One card per answer: the last read is the one the owner is looking at.
      draft.report = reports[reports.length - 1];
      if (!draft.text) draft.text = draft.report.title;
    }
    if (truncated) {
      draft.truncated = true;
    }
    if (capReached) {
      // Only the step cap may say "the tool loop was capped". A clipped card or
      // a cut tool result already says so where it happened and must not put a
      // false step-cap claim in the owner's mouth.
      draft.text = draft.text
        ? `${draft.text} ${ASSISTANT_LOOP_TRUNCATED_NOTE}`
        : ASSISTANT_LOOP_TRUNCATED_NOTE;
    } else if (budgetSpent) {
      draft.text = draft.text
        ? `${draft.text} ${ASSISTANT_LOOP_TIMEOUT_NOTE}`
        : ASSISTANT_LOOP_TIMEOUT_NOTE;
    }
    this.finalizeEvidence(draft, evidence, reports);

    // #265: what the next follow-up may refer to without re-asking. Recorded
    // only after the answer was actually produced and stored.
    await this.storeAssistantTurn(userId, conversation.id, draft, {
      ...(lastIntent ? { lastIntent } : {}),
      ...(entities.length > 0 ? { entities } : {}),
      ...(draft.report
        ? { numbers: memoryNumbersFromMetrics(draft.report.metrics) }
        : {}),
    });
    return draft;
  }

  /**
   * Attach evidence and the grounding verdict to an answer that used tools.
   *
   * Called on every path that read something and returns to the owner (a final
   * answer, a clarification, a plan-refused tool), so a card is never detached
   * from the sources it was computed from. When the model printed a number no
   * tool reported, its prose is replaced by the card's own fields, which are
   * tool output by construction.
   */
  private finalizeEvidence(
    draft: AssistantMessageResponse,
    evidence: readonly AssistantEvidence[],
    reports: readonly AssistantReport[],
  ): void {
    if (evidence.length === 0) return;
    const numericCheck = checkNumericClaims(
      draft.text,
      this.numericCorpus(reports, evidence),
    );
    if (numericCheck === 'failed') {
      const fallback = groundedFallback(reports);
      if (fallback) draft.text = fallback;
    }
    draft.evidence = [...evidence];
    draft.grounding = buildGrounding(evidence, numericCheck);
  }

  /**
   * Record what the owner was shown, report card and draft included.
   *
   * Stored as it was rendered: a reloaded thread must show the same numbers and
   * the same confirmation card the owner actually saw, not a report recomputed
   * from rows that have moved since.
   *
   * Its last step is the memory update of #265. A turn that threw never reaches
   * this method, so a failed exchange leaves memory untouched.
   */
  private async storeAssistantTurn(
    userId: string,
    conversationId: string,
    draft: AssistantMessageResponse,
    memoryUpdate: AssistantMemoryUpdate = {},
  ): Promise<void> {
    const action = draft.action;
    const ingredients = action
      ? recipeTriples(recipeIngredientsOf(action.args?.recipe ?? action.recipe))
      : [];
    await this.conversationService.appendTurn(userId, conversationId, {
      role: 'assistant',
      text: draft.text,
      // `undefined` is dropped by the mapper, so an absent card stays absent
      // on the wire rather than becoming a `null` a client must special-case.
      report: draft.report as Record<string, unknown> | undefined,
      action: action as Record<string, unknown> | undefined,
      // Binding columns are written once, with the card: the hash excludes the
      // recipe, whose client-side answers are checked separately at confirm.
      ...(action ? { argsHash: canonicalArgsHash(action.args) } : {}),
      ...(ingredients.length
        ? { recipeHash: canonicalRecipeHash(ingredients) }
        : {}),
      ...(action
        ? { riskLevel: action.risk, expiresAt: new Date(action.expiresAt) }
        : {}),
    });
    await this.recordMemory(userId, conversationId, memoryUpdate);
  }

  /**
   * Earlier-turn memory, or nothing when it cannot be read.
   *
   * Fail-open on purpose: memory improves a follow-up, it is not a
   * precondition of answering, and a database hiccup must not fail the chat.
   */
  private async readMemory(
    userId: string,
    conversationId: string,
  ): Promise<AssistantMemory> {
    try {
      return await this.conversationService.readMemory(userId, conversationId);
    } catch {
      this.logger.warn('Assistant memory read failed');
      return emptyMemory();
    }
  }

  /**
   * Best-effort memory update.
   *
   * The answer is already stored when this runs: a memory outage may cost the
   * next turn its context but must never turn a delivered reply into a 500.
   */
  private async recordMemory(
    userId: string,
    conversationId: string,
    update: AssistantMemoryUpdate,
  ): Promise<void> {
    try {
      await this.conversationService.recordMemory(
        userId,
        conversationId,
        update,
      );
    } catch {
      this.logger.warn('Assistant memory update failed');
    }
  }

  // ------------------------------------------------------------------ execute

  /**
   * Run one tool the owner explicitly confirmed.
   *
   * `confirmation` is checked first and on its own: a proposal that was merely
   * rendered must be able to never execute itself, whatever it claims to be.
   * The arguments are then re-validated from scratch — they are echoed back by
   * a client and are therefore instructions, not trust — against the EXECUTE
   * shapes, which is the only door `create` / `inventoryItemId` /
   * `createIfMissing` may come through.
   */
  async execute(
    userId: string,
    dto: ExecuteAssistantDto,
  ): Promise<ExecuteAssistantResult> {
    // One trace id for the whole call: it goes on every audit row this
    // execution writes and back to the client as `requestId`.
    const requestId = randomUUID();

    // W0-09: validation, binding and idempotency all come before the charge.
    // A refused confirmation, a mismatched proposal and a replay are not AI
    // work and must not spend the owner's monthly quota.
    if (dto.confirmation !== true) {
      throw new BadRequestException('assistant.confirmation_required');
    }
    if (!isExecutableAssistantTool(dto.tool)) {
      throw new BadRequestException('assistant.invalid_tool');
    }
    const args = validateExecuteArgs(dto.tool, dto.args);

    // From wave 0 the proposal id is mandatory. The operator-only flag keeps
    // the pre-binding path alive for one rollout window; every check below is
    // skipped in that mode, so it is never half-enforced.
    const legacyExecute =
      this.config.get<string>('ASSISTANT_LEGACY_EXECUTE') === 'true';
    if (!dto.actionId && !legacyExecute) {
      throw new BadRequestException('assistant.action_required');
    }

    const conversation = await this.conversationService.ensure(
      userId,
      dto.conversationId,
    );

    let binding: AssistantProposalBinding | null = null;
    let proposalIndex = -1;
    if (legacyExecute) {
      if (dto.actionId) {
        proposalIndex = conversation.messages.findIndex((turn) => {
          const action = turn.action;
          if (
            typeof action !== 'object' ||
            action === null ||
            Array.isArray(action)
          ) {
            return false;
          }
          const record = action as Record<string, unknown>;
          return record.actionId === dto.actionId && record.tool === dto.tool;
        });
        if (proposalIndex < 0) {
          throw new BadRequestException('assistant.action_not_found');
        }
      }
    } else {
      binding = await this.conversationService.findProposalBinding(
        userId,
        conversation.id,
        dto.actionId as string,
        dto.tool,
      );
      if (!binding) {
        throw new BadRequestException('assistant.action_not_found');
      }
      proposalIndex = binding.turnIndex;
      // An `executing` turn belongs to a write that is still in flight: it is
      // not a decision, so it must never answer with a successful replay.
      if (binding.actionStatus === 'executing') {
        throw new ConflictException('assistant.action_in_progress');
      }
      // A decided turn has already been applied or dismissed by the owner:
      // answer like the original success, with no write and no second turn.
      if (binding.actionStatus !== null) {
        return this.replay(conversation.id);
      }
      const deadline = epochOf(binding.expiresAt);
      if (!Number.isFinite(deadline) || deadline <= Date.now()) {
        throw new BadRequestException('assistant.proposal_expired');
      }
      if (!binding.argsHash || binding.argsHash !== canonicalArgsHash(args)) {
        throw new BadRequestException('assistant.proposal_mismatch');
      }
      this.assertRecipeMatches(binding, args);
      if (
        binding.riskLevel === 3 &&
        dto.confirmationText !== ASSISTANT_CONFIRMATION_TEXT
      ) {
        throw new BadRequestException('assistant.confirmation_text_required');
      }
    }

    // Charged only now: every refusal above was free, and a replay returned
    // before reaching this point. A failed write below is refunded.
    await this.planLimits.consumeAiQuota(userId);
    try {
      return await this.performWrite(
        userId,
        dto.tool,
        dto,
        args,
        requestId,
        conversation.id,
        proposalIndex,
        binding,
      );
    } catch (error) {
      if (this.shouldRefundQuota(error)) await this.refundQuota(userId);
      throw error;
    }
  }

  /** The charged half of `execute`: claim, write, audit, record. */
  private async performWrite(
    userId: string,
    tool: AssistantExecutableToolName,
    dto: ExecuteAssistantDto,
    args: Record<string, unknown>,
    requestId: string,
    conversationId: string,
    proposalIndex: number,
    binding: AssistantProposalBinding | null,
  ): Promise<ExecuteAssistantResult> {
    if (proposalIndex >= 0) {
      const claimed = await this.conversationService.claimAction(
        userId,
        conversationId,
        proposalIndex,
      );
      // The claim belongs to an earlier confirmation. Read the proposal again
      // instead of assuming success: the winner may still be writing.
      if (!claimed) {
        if (!binding) {
          // The legacy path has no stored proposal to re-read.
          return {
            ok: true,
            message: this.i18n.t('assistant.action_executed'),
            conversationId,
          };
        }
        const fresh = await this.conversationService.findProposalBinding(
          userId,
          conversationId,
          dto.actionId as string,
          dto.tool,
        );
        // Only a committed (or previously decided) turn is a true replay.
        if (
          fresh?.actionStatus === 'applied' ||
          fresh?.actionStatus === 'dismissed'
        ) {
          return this.replay(conversationId);
        }
        // No write ran on this request, so the charge is given back and the
        // owner is told the truth: the first write is still in flight.
        await this.refundQuota(userId);
        throw new ConflictException('assistant.action_in_progress');
      }
    }

    let result: WriteResult;
    try {
      result = await this.runWrite(userId, tool, args);
      // W0-10: menu writes retire their own caches; inventory writes have no
      // cache manager, so the assistant snapshot is retired here for every
      // tool. Fail-open: the committed write is never undone by a cache miss.
      await this.contextService?.invalidate?.(userId);
    } catch (err) {
      // A failed write never happened, so the proposal goes back to pending
      // and the owner can retry it.
      if (proposalIndex >= 0) {
        await this.conversationService.releaseAction(
          userId,
          conversationId,
          proposalIndex,
        );
      }
      throw err;
    }

    // The write is committed. Settle the proposal NOW, before any later step
    // can fail: a retry must replay this change, never write it a second time.
    if (proposalIndex >= 0) {
      await this.conversationService.commitAction(
        userId,
        conversationId,
        proposalIndex,
      );
    }

    // Audit is a separate step AFTER the write: an audit outage must not undo
    // a change that stands, so its failure propagates without releasing the
    // claim. A write that threw above is never recorded here.
    const auditIds: string[] = [];
    const failureKey = result.failedAfterCommit;
    for (const audit of result.audits) {
      // An audit without a target cannot be persisted (`targetId` is a UUID).
      // The write stands, so surface the gap instead of reporting success —
      // never send an empty id to the database and turn this into an outage.
      // An audit without a target cannot be persisted (`targetId` is a UUID).
      // The write still stands, so we record what we can and never turn a
      // successful, committed write into a 500 over a missing id (#578).
      if (!audit.targetId) {
        continue;
      }
      const recorded = await this.auditService?.record({
        actorId: userId,
        action: audit.action,
        targetType: audit.targetType,
        targetId: audit.targetId,
        details: {
          before: audit.before ?? null,
          after: audit.after ?? null,
          conversationId,
          actionId: dto.actionId ?? null,
          requestId,
          source: 'assistant',
        },
        source: 'assistant',
        requestId,
        conversationId,
      });
      if (recorded) auditIds.push(recorded.id);
    }

    // A committed write that failed its proof is already claimed and audited:
    // surface the error WITHOUT releasing the proposal, so a retry replays the
    // original success instead of writing the change a second time.
    if (failureKey) throw new InternalServerErrorException(failureKey);

    // The envelope key follows the outcome, never the HTTP status: a partial
    // write is 200 with `ok:false` and the partial message.
    const key =
      result.ok === false
        ? 'assistant.action_partial'
        : 'assistant.action_executed';
    const message = this.i18n.t(key);

    // Only what ran is recorded: a rejected write leaves the thread exactly as
    // it was, so the owner never sees an «applied» badge over a change that
    // did not happen. A partial IS applied: the item stands and its proposal
    // stays claimed so a retry cannot duplicate it.
    const turn = await this.conversationService.appendTurn(
      userId,
      conversationId,
      {
        role: 'assistant',
        text: message,
        action: { tool, args },
      },
    );
    await this.conversationService.markAction(
      userId,
      conversationId,
      turn.messages.length - 1,
      'applied',
    );
    // #265: a confirmed change is part of what the next question may refer to.
    // Best-effort: the write is committed and must not be reported as failed
    // because memory could not be stored.
    await this.recordMemory(userId, conversationId, {
      lastIntent: tool,
      entities: memoryEntitiesFromArgs(dto.args, args),
    });
    return {
      ok: result.ok,
      message,
      conversationId,
      requestId,
      // Production DI always records at least one row; the fallback only
      // serves manual constructions that carry no AuditService.
      auditId: auditIds[0] ?? requestId,
      result: {
        tool,
        verifiedAt: result.verifiedAt,
        ...(result.before ? { before: result.before } : {}),
        ...(result.after ? { after: result.after } : {}),
      },
      ...(result.partial ? { partial: result.partial } : {}),
    };
  }

  /** The repeated confirmation: success the owner already got, nothing more. */
  private replay(conversationId: string): ExecuteAssistantResult {
    return {
      ok: true,
      message: this.i18n.t('assistant.action_executed'),
      conversationId,
      replayed: true,
    };
  }

  /**
   * The recipe is bound as a multiset of `(name, qty, unit)` triples.
   *
   * The client may deselect ingredients and may choose `create` /
   * `inventoryItemId` after seeing the card, but it cannot change a quantity,
   * introduce an ingredient the owner never approved, or echo an approved one
   * twice to double the recipe's cost. The stored hash is the equality fast
   * path; the stored proposal payload is what makes a subset checkable.
   */
  private assertRecipeMatches(
    binding: AssistantProposalBinding,
    args: Record<string, unknown>,
  ): void {
    const proposed = recipeTriples(
      recipeIngredientsOf(
        (binding.action.args as Record<string, unknown> | undefined)?.recipe ??
          binding.action.recipe,
      ),
    );
    const submitted = recipeTriples(recipeIngredientsOf(args.recipe));
    const mismatch = () =>
      new BadRequestException('assistant.proposal_mismatch');
    if (proposed.length && !binding.recipeHash) throw mismatch();

    // A Set would accept `[ approved, approved ]` for a one-ingredient
    // proposal: count each triple instead, so the echo is a true subset.
    const remaining = new Map<string, number>();
    for (const triple of proposed) {
      const key = tripleKey(triple);
      remaining.set(key, (remaining.get(key) ?? 0) + 1);
    }
    for (const triple of submitted) {
      const key = tripleKey(triple);
      const left = remaining.get(key) ?? 0;
      if (left === 0) throw mismatch();
      remaining.set(key, left - 1);
    }
    if (
      submitted.length === proposed.length &&
      binding.recipeHash !== null &&
      canonicalRecipeHash(submitted) !== binding.recipeHash
    ) {
      throw mismatch();
    }
  }

  /**
   * One confirmed write, through the module that owns the rule behind it.
   *
   * The assistant never reaches into another module's repository: the plan
   * ceiling, the slug, the language normalisation and the unit derivation all
   * live in `MenuService` / `InventoryService` / `RecipeService`, and a write
   * that bypassed them would be a write no owner of the product would be able
   * to make.
   */
  private async runWrite(
    userId: string,
    tool: AssistantExecutableToolName,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    switch (tool) {
      case 'price_update':
        return this.applyPriceUpdate(userId, args);
      case 'menu_item':
        return this.createMenuItem(userId, args);
      case 'menu_create':
        return this.createMenu(userId, args);
      case 'category_create':
        return this.createCategory(userId, args);
      case 'theme_apply':
        return this.applyTheme(userId, args);
      case 'inventory_create':
        return this.createIngredient(userId, args);
      case 'stock_in':
        return this.recordStockIn(userId, args);
      case 'stock_adjust':
        return this.adjustStock(userId, args);
    }
    // Unreachable through the DTO guard and `parseToolCall`, but a write must
    // never fall through to the stock report or to another write.
    throw new BadRequestException('assistant.invalid_tool');
  }

  /**
   * Only server-side failures give a charge back (W0-09).
   *
   * A 4xx is the owner's own bad request or a refused plan and stays charged;
   * a 5xx or a transport error means no answer was delivered.
   */
  private shouldRefundQuota(error: unknown): boolean {
    if (error instanceof HttpException) return error.getStatus() >= 500;
    return true;
  }

  /** Best-effort refund: a cache/database outage must not mask the real error. */
  private async refundQuota(userId: string): Promise<void> {
    try {
      await this.planLimits.refundAiQuota(userId);
    } catch {
      this.logger.warn('Assistant quota refund failed');
    }
  }

  // ------------------------------------------------------------------- upstream

  private readSettings() {
    const read = (key: string): string =>
      this.config.get<string>(key)?.trim() ?? '';
    const rawTimeout = Number(read('AI_TIMEOUT_MS'));
    return {
      // A trailing slash is stripped so `${base}/chat/completions` cannot become
      // a double slash the vendor answers with a redirect.
      baseUrl: (read('AI_BASE_URL') || DEFAULT_BASE_URL).replace(/\/+$/, ''),
      apiKey: read('AI_API_KEY'),
      model: read('AI_MODEL') || DEFAULT_MODEL,
      timeoutMs:
        Number.isFinite(rawTimeout) && rawTimeout > 0
          ? rawTimeout
          : DEFAULT_TIMEOUT_MS,
    };
  }

  /**
   * The first prompt of a question: system rules, then optional memory, then
   * the replayed history, with the owner's own words last.
   *
   * Kept identical to the pre-loop prompt so the single-call conversation is
   * byte-for-byte what it was; later steps only append tool messages.
   */
  private initialMessages(
    dto: MessageAssistantDto,
    memory: AssistantMemory,
  ): UpstreamMessage[] {
    const memoryContext = buildMemoryContext(memory);
    return [
      { role: 'system', content: ASSISTANT_SYSTEM_PROMPT },
      ...(memoryContext ? [{ role: 'system', content: memoryContext }] : []),
      ...buildUpstreamMessages(dto.history),
      { role: 'user', content: dto.prompt },
    ];
  }

  /**
   * How many tool executions one question may run.
   *
   * `ASSISTANT_MAX_STEPS` is the documented knob (default 3); the ceiling keeps
   * a misconfiguration from turning one question into a long loop. A value
   * that is not a positive integer falls back to the default, never to zero.
   */
  private maxSteps(): number {
    const raw = Number(this.config.get<string>('ASSISTANT_MAX_STEPS'));
    if (!Number.isInteger(raw) || raw < 1) return ASSISTANT_MAX_STEPS_DEFAULT;
    return Math.min(raw, ASSISTANT_MAX_STEPS_CEILING);
  }

  /** One executed call echoed back to the vendor in its own protocol shape. */
  private toolRequest(
    call: UpstreamToolCall,
    index: number,
  ): UpstreamToolRequest {
    return {
      // A provider that sent no id still needs the result paired with the
      // request; the position is the one stable name both messages can share.
      id: call.id ?? `call_${index}`,
      type: 'function',
      function: {
        name: call.name,
        arguments:
          typeof call.rawArgs === 'string'
            ? call.rawArgs
            : JSON.stringify(call.rawArgs),
      },
    };
  }

  /**
   * One tool result as the model reads it.
   *
   * The card is already built from the whole result; this is only the copy in
   * the next prompt, so a big pantry is capped. A cut result says so and lifts
   * the answer's truncation flag: the model must know it saw a prefix.
   */
  private toolResultContent(report: AssistantReport): {
    content: string;
    truncated: boolean;
  } {
    const raw = JSON.stringify(report);
    if (raw.length <= ASSISTANT_TOOL_RESULT_MAX_CHARS) {
      return { content: raw, truncated: false };
    }
    // Keep the upstream payload valid JSON: a bare slice plus an ellipsis is
    // not parseable by the model. Wrap the prefix in an envelope instead (#580).
    return {
      content: JSON.stringify({
        truncated: true,
        partial: raw.slice(0, ASSISTANT_TOOL_RESULT_MAX_CHARS),
      }),
      truncated: true,
    };
  }

  /** The ISO window a tool was actually asked for, when it named one. */
  private evidenceWindow(
    args: Record<string, unknown>,
  ): { from: string; to: string } | undefined {
    const from = asText(args.from);
    const to = asText(args.to);
    return from && to ? { from, to } : undefined;
  }

  /**
   * The numbers an answer is allowed to print: the rendered reports and the
   * numeric tool arguments.
   *
   * Deliberately not `JSON.stringify(toolOutput)`: ids are UUIDs full of digits
   * and timestamps are dates, and matching a made-up number against a fragment
   * of either would make the check meaningless. Only what the owner could have
   * read on the card (plus a number the model itself passed) counts.
   */
  private numericCorpus(
    reports: readonly AssistantReport[],
    evidence: readonly AssistantEvidence[],
  ): string {
    const parts: string[] = [];
    for (const report of reports) {
      parts.push(report.title, report.period, report.footer ?? '');
      for (const metric of report.metrics) {
        parts.push(metric.label, metric.value, metric.delta ?? '');
      }
      for (const row of report.rows ?? []) {
        parts.push(row.label, row.value, String(row.share));
      }
      if (report.totalRows !== undefined) parts.push(String(report.totalRows));
    }
    for (const entry of evidence) {
      for (const value of Object.values(entry.args ?? {})) {
        if (typeof value === 'number') parts.push(String(value));
      }
    }
    return parts.join('\n');
  }

  private async callUpstream(
    settings: ReturnType<AssistantService['readSettings']>,
    messages: UpstreamMessage[],
    timeoutMs: number,
  ): Promise<unknown> {
    try {
      const response = await fetch(`${settings.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${settings.apiKey}`,
        },
        body: JSON.stringify({
          model: settings.model,
          messages,
          tools: ASSISTANT_UPSTREAM_TOOLS,
          tool_choice: 'auto',
        }),
        // `AbortSignal.timeout` is unref'd, so a hung vendor can never hold a
        // worker (or the process) open past this budget. `timeoutMs` is what is
        // left of the answer's ONE budget, never a fresh AI_TIMEOUT_MS.
        signal: AbortSignal.timeout(Math.max(1, timeoutMs)),
      });
      if (!response.ok) {
        throw new BadGatewayException('assistant.ai_upstream_error');
      }
      return await response.json();
    } catch (err) {
      // The 502s thrown above carry their own key and leave as they are.
      // Everything else — DNS, TLS, a refused socket, the abort timeout, an
      // HTML page where JSON was promised — is indistinguishable from outside.
      if (err instanceof HttpException) throw err;
      // Machine code only: the request carries the owner's own question and
      // `err.message` is free text that may quote it back into the log.
      const raw = (err as { code?: unknown })?.code ?? (err as Error)?.name;
      const code = typeof raw === 'string' && raw !== '' ? raw : 'unknown';
      this.logger.warn(`Assistant upstream failed: ${code.slice(0, 32)}`);
      throw new BadGatewayException('assistant.ai_upstream_error');
    }
  }

  // -------------------------------------------------------------------- dispatch

  /**
   * One tool, sent down the half of the registry that owns it.
   *
   * `kind` is read from `ASSISTANT_TOOL_HANDLERS` — never inferred from the name
   * or from the shape of a response — so a write cannot reach a report builder
   * and a read cannot reach a write builder. The extra `POST /assistant/message`
   * step below only stamps the draft with its per-turn `actionId`.
   */
  private async runTool(
    userId: string,
    tool: AssistantToolName,
    args: Record<string, unknown>,
  ): Promise<
    | { kind: 'read'; report: AssistantReport; sourceIds: string[] }
    | { kind: 'write'; action: AssistantActionProposal }
  > {
    if (ASSISTANT_TOOL_HANDLERS[tool].kind === 'write') {
      return {
        kind: 'write',
        action: await this.proposeAction(
          userId,
          tool as AssistantExecutableToolName,
          args,
        ),
      };
    }
    return {
      kind: 'read',
      ...(await this.runReadTool(userId, tool as AssistantReadToolName, args)),
    };
  }

  /**
   * The eight write tools, one builder each.
   *
   * `price_update` and `menu_item` resolve stored rows before building their
   * card; the other six are pure and echo the arguments they were handed. Every
   * branch PROPOSES — no branch writes.
   *
   * #266: a target is proven before its card exists. `category_create` /
   * `theme_apply` read the menu through the menu module's owner-scoped
   * `getMenuById`, and `stock_in` / `stock_adjust` read the pantry row through
   * the inventory module's, so a draft can never name a row another tenant
   * holds. A name that matched several rows never reaches this method at all:
   * the resolver raises the clarification first.
   */
  private async proposeAction(
    userId: string,
    tool: AssistantExecutableToolName,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    switch (tool) {
      case 'price_update':
        return this.buildPriceDraft(userId, args);
      case 'menu_item':
        return this.buildMenuItemDraft(userId, args);
      case 'menu_create':
        return buildMenuCreateAction({ args });
      case 'category_create': {
        const menu = await this.requireOwnedMenu(userId, asText(args.menuId));
        return buildCategoryCreateAction({ args, menuName: asText(menu.name) });
      }
      case 'theme_apply': {
        const menu = await this.requireOwnedMenu(userId, asText(args.menuId));
        return buildThemeApplyAction({ args, menuName: asText(menu.name) });
      }
      case 'inventory_create':
        return buildInventoryCreateAction({ args });
      case 'stock_in': {
        const item = await this.requireOwnedInventoryItem(
          userId,
          asText(args.itemId),
        );
        return buildStockInAction({
          args,
          itemName: asText(item?.item?.name),
        });
      }
      case 'stock_adjust': {
        const item = await this.requireOwnedInventoryItem(
          userId,
          asText(args.itemId),
        );
        return buildStockAdjustAction({
          args,
          itemName: asText(item?.item?.name),
        });
      }
    }
    // Unreachable through the registry, but a write name must never be read as
    // a report.
    throw new BadRequestException('assistant.invalid_tool');
  }

  // ----------------------------------------------------------------- read tools

  /**
   * One read tool: the card plus the ids its output was computed from.
   *
   * The ids feed the answer's evidence, so a client can point at the same rows
   * the card counts. Aggregates (sales, customers, theme) have none: their
   * output is a sum or a suggestion, not a set of rows.
   */
  private async runReadTool(
    userId: string,
    tool: AssistantReadToolName,
    args: Record<string, unknown>,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    switch (tool) {
      case 'sales_report': {
        const days =
          typeof args.days === 'number' ? args.days : DEFAULT_SALES_DAYS;
        // ONE clock per read: the default window and the card's stamp agree,
        // and `days=7` is seven LOCAL calendar days, never 7×24 hours.
        const now = new Date();
        const window = this.readWindow(args, days, now);
        const overview = await this.reportsService.getOverview(userId, {
          ...window,
          include: ['sales', 'breakdowns'],
        });
        // The reports clamp is authoritative: a card never claims a window the
        // overview did not actually cover.
        return {
          report: buildSalesReport(
            salesReportInputFromOverview(
              overview,
              overview.range.trendDays,
              now,
              days,
            ),
          ),
          sourceIds: [],
        };
      }
      case 'stock_audit': {
        const overview = await this.reportsService.getOverview(userId, {
          include: ['inventory'],
        });
        return {
          report: buildStockReport({
            ...stockReportInputFromOverview(overview),
            now: new Date(),
          }),
          sourceIds: collectSourceIds(overview.inventory?.lowStock),
        };
      }
      case 'customer_insight': {
        const days =
          typeof args.days === 'number' ? args.days : DEFAULT_CUSTOMER_DAYS;
        const now = new Date();
        const insight = await this.reportsService.getCustomerInsight(
          userId,
          this.readWindow(args, days, now),
        );
        return {
          report: buildCustomerInsight(
            customerInsightInputFromReport(insight, now, days),
          ),
          sourceIds: [],
        };
      }
      case 'inventory_search':
        return this.buildInventorySearch(userId, args);
      case 'recipe_lookup':
        return this.buildRecipeLookup(userId, args);
      case 'theme_suggest':
        return { report: this.buildThemeSuggestion(args), sourceIds: [] };
      case 'menu_engineering': {
        const days =
          typeof args.days === 'number'
            ? args.days
            : DEFAULT_MENU_ENGINEERING_DAYS;
        // ONE clock per read, like sales_report: the default window and the
        // card's stamp agree.
        const now = new Date();
        const matrix = await this.reportsService.getMenuEngineering(
          userId,
          this.readWindow(args, days, now),
        );
        // An owner with no menu item has no matrix to read: the same
        // "nothing to show yet" answer the pantry gives, never an empty card.
        if (matrix.totalRows === 0) {
          throw new NotFoundException('assistant.menu_engineering_no_items');
        }
        return {
          report: buildMenuEngineeringReport({
            matrix,
            now,
            requestedDays: days,
          }),
          // The analysed items are the rows the card was computed from.
          sourceIds: matrix.rows.map((row) => row.menuItemId),
        };
      }
    }
    // Unreachable through the registry, but a read must never be executed as a
    // write.
    throw new BadRequestException('assistant.invalid_tool');
  }

  /**
   * The window handed to ReportsService.
   *
   * Explicit ISO `from`/`to` (validated by the tool schema) win; otherwise the
   * bounds are whole LOCAL days ending today. ReportsService owns the day-level
   * inversion check and the 30-day clamp, so a bad range surfaces as its own
   * `reports.invalid_range` 400 rather than an assistant-local guess.
   */
  private readWindow(
    args: Record<string, unknown>,
    days: number,
    now: Date,
  ): { from: string; to: string } {
    const today = startOfLocalDay(now);
    return {
      from:
        typeof args.from === 'string'
          ? args.from
          : localDayKey(addLocalDays(today, -(days - 1))),
      to: typeof args.to === 'string' ? args.to : localDayKey(today),
    };
  }

  /**
   * Turn the names a model heard into ids this owner actually owns (W0-11).
   *
   * The returned object is a copy: the model's payload stays untouched, while
   * every tool below — and the proposal the client echoes back — sees only ids.
   * A name matching nothing is a 404 and several are a clarification (#266);
   * neither leaks whether a same-named row exists in another tenant.
   */
  private async resolveNames(
    userId: string,
    tool: AssistantToolName,
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const resolved: Record<string, unknown> = { ...args };
    const itemName = asText(resolved.itemName).trim();
    if (itemName) {
      if (tool === 'recipe_lookup') {
        resolved.menuItemId = await this.resolveMenuItemId(userId, itemName);
      } else if (tool === 'price_update') {
        const ids = Array.isArray(resolved.itemIds)
          ? [...(resolved.itemIds as unknown[])]
          : [];
        const id = await this.resolveMenuItemId(userId, itemName);
        if (!ids.includes(id)) ids.push(id);
        resolved.itemIds = ids;
      } else if (tool === 'stock_in' || tool === 'stock_adjust') {
        resolved.itemId = await this.resolveInventoryItemId(userId, itemName);
      }
      delete resolved.itemName;
    }
    const categoryName = asText(resolved.categoryName).trim();
    if (categoryName) {
      resolved.categoryId = await this.resolveCategoryId(userId, categoryName);
      delete resolved.categoryName;
    }
    const menuName = asText(resolved.menuName).trim();
    if (menuName) {
      resolved.menuId = await this.resolveMenuId(userId, menuName);
      delete resolved.menuName;
    }
    // The same bound the confirmation card previews: consent and blast radius
    // must be identical, never a 20-line card applying to 200 items.
    if (
      Array.isArray(resolved.itemIds) &&
      resolved.itemIds.length > MAX_ACTION_CHANGES
    ) {
      throw new BadRequestException('assistant.too_many_targets');
    }
    return resolved;
  }

  /** Exact, whitespace- and case-insensitive match — no substring guessing. */
  private normalizeName(value: unknown): string {
    return asText(value).trim().toLowerCase().replace(/\s+/g, ' ');
  }

  /**
   * One match, or the caller's own answer for zero / many.
   *
   * Zero is the ordinary 404. Many is not an error the owner caused: it is a
   * question with too little information, so it carries the candidates and
   * `AssistantService.message` turns it into a clarification card (#266).
   */
  private oneTarget(matches: AssistantClarificationOption[]): string {
    if (matches.length === 0) {
      throw new NotFoundException('assistant.target_not_found');
    }
    if (matches.length > 1) {
      throw new AssistantAmbiguousTargetError(matches);
    }
    return matches[0].id;
  }

  /** This owner's menu trees, never another tenant's. */
  private async ownedTrees(userId: string): Promise<MenuResponse[]> {
    const { items: menus } = await this.menuRepository.findMenusByUserId(
      userId,
      { limit: MAX_MENUS_SCANNED },
    );
    const trees: MenuResponse[] = [];
    for (const menu of menus ?? []) {
      const tree = await this.menuRepository.findMenuById(menu.id);
      if (tree && tree.userId === userId) trees.push(tree);
    }
    return trees;
  }

  private async resolveMenuItemId(
    userId: string,
    name: string,
  ): Promise<string> {
    const wanted = this.normalizeName(name);
    const trees = await this.ownedTrees(userId);
    const matches: AssistantClarificationOption[] = [];
    for (const tree of trees) {
      for (const category of tree.categories ?? []) {
        for (const item of category.items ?? []) {
          const names = [
            item.name,
            ...(item.translations ?? []).map((row) => row.name ?? ''),
          ];
          if (names.some((row) => this.normalizeName(row) === wanted)) {
            matches.push({
              id: item.id,
              label: item.name,
              // Two «چای» differ only by where they live; the hint is what
              // makes the card a choice instead of a riddle.
              hint: [tree.name, category.name].filter(Boolean).join(' / '),
            });
          }
        }
      }
    }
    return this.oneTarget(matches);
  }

  private async resolveCategoryId(
    userId: string,
    name: string,
  ): Promise<string> {
    const wanted = this.normalizeName(name);
    const trees = await this.ownedTrees(userId);
    const matches: AssistantClarificationOption[] = [];
    for (const tree of trees) {
      for (const category of tree.categories ?? []) {
        const names = [
          category.name,
          ...(category.translations ?? []).map((row) => row.name ?? ''),
        ];
        if (names.some((row) => this.normalizeName(row) === wanted)) {
          matches.push({
            id: category.id,
            label: category.name,
            hint: tree.name,
          });
        }
      }
    }
    return this.oneTarget(matches);
  }

  private async resolveMenuId(userId: string, name: string): Promise<string> {
    const wanted = this.normalizeName(name);
    const trees = await this.ownedTrees(userId);
    return this.oneTarget(
      trees
        .filter((tree) => this.normalizeName(tree.name) === wanted)
        .map((tree) => ({ id: tree.id, label: tree.name })),
    );
  }

  private async resolveInventoryItemId(
    userId: string,
    name: string,
  ): Promise<string> {
    const wanted = this.normalizeName(name);
    // `listItems.search` is a substring filter: the exact-name row can sit
    // beyond the first page. Walk all pages before deciding it is absent.
    const { rows } = await this.readWholePantry(userId, { search: name });
    const matches = rows
      .filter((row) => this.normalizeName(row.name) === wanted)
      .map((row) => ({
        id: asId(row._id),
        label: asText(row.name),
        hint: asText(row.baseUnit),
      }))
      .filter((row) => row.id !== '');
    return this.oneTarget(matches);
  }

  /**
   * The pantry, optionally narrowed to a name or to the reorder list.
   *
   * An empty pantry is the one answer that has no card: «0 found» against zero
   * rows the owner never created is a dead end, so the read says so instead —
   * `assistant.no_items_yet`. A filtered read that simply matched nothing is a
   * different answer and gets a real (empty) card.
   *
   * The card is what gets stored on the turn and re-read with the thread, so it
   * keeps a bounded number of rows (#22): the read still walks every page to
   * count the pantry exactly, but only the first
   * {@link INVENTORY_SEARCH_ROW_LIMIT} rows are kept and printed.
   */
  private async buildInventorySearch(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    const search = asText(args.search).trim();
    const lowStock = args.lowStock === true;
    const { rows, seen, total, lowCount, truncated } =
      await this.readWholePantry(
        userId,
        { search, lowStock },
        INVENTORY_SEARCH_ROW_LIMIT,
      );
    if (rows.length === 0 && !search && !lowStock) {
      throw new NotFoundException('assistant.no_items_yet');
    }
    return {
      report: buildInventorySearchReport({
        ...(truncated ? { truncated, totalRows: total } : {}),
        itemCount: seen,
        lowCount,
        items: rows.map((row) => ({
          label: asText(row.name),
          qty: asNumber(row.currentStock),
          baseUnit: asText(row.baseUnit),
          // The service already filtered by `$expr` when `lowStock` was asked
          // for; comparing the stored numbers keeps one rule for the card whether
          // or not the read was narrowed.
          low: asNumber(row.currentStock) <= asNumber(row.minStock),
        })),
      }),
      // The rows the card printed, not the whole pantry: evidence must describe
      // what was actually handed to the owner.
      sourceIds: collectSourceIds(rows),
    };
  }

  /**
   * Every matching pantry row, across all pages (W0-06), counted exactly.
   *
   * A single `listItems` page used to cap the card at 100 rows while footer
   * claimed the whole pantry. Walking to `total` keeps the card's count and bars
   * honest; a short read is flagged so the builder can print what was missed.
   *
   * `keepRows` bounds what is retained in memory (and therefore what a stored
   * card can contain): every row is still counted for `total` and `lowCount`,
   * but only the first `keepRows` are collected. The default keeps everything,
   * which is what exact-name resolution needs.
   */
  private async readWholePantry(
    userId: string,
    filters: { search?: string; lowStock?: boolean },
    keepRows = Number.POSITIVE_INFINITY,
  ): Promise<{
    rows: StockRow[];
    /** Rows the read actually walked; equals `total` on a complete read. */
    seen: number;
    total: number;
    lowCount: number;
    truncated: boolean;
  }> {
    const rows: StockRow[] = [];
    let lowCount = 0;
    let seen = 0;
    let total = 0;
    let page = 1;
    while (true) {
      const result = await this.inventoryService.listItems(userId, {
        ...(filters.search ? { search: filters.search } : {}),
        ...(filters.lowStock ? { lowStock: filters.lowStock } : {}),
        includeInactive: false,
        pageNumber: page,
        pageSize: PANTRY_SCAN_LIMIT,
      });
      const batch = (result?.items ?? []) as StockRow[];
      seen += batch.length;
      total = typeof result?.total === 'number' ? result.total : seen;
      for (const row of batch) {
        if (asNumber(row.currentStock) <= asNumber(row.minStock)) lowCount++;
        if (rows.length < keepRows) rows.push(row);
      }
      if (batch.length === 0 || seen >= total) {
        return { rows, seen, total, lowCount, truncated: rows.length < total };
      }
      page++;
    }
  }

  /**
   * One menu item's recipe and what a serving costs right now.
   *
   * An item the owner cannot reach, and an item that simply has no recipe, are
   * the same answer: `assistant.recipe_not_found`. Both are 404, and neither
   * confirms that somebody else's id exists.
   *
   * Quantities come from the stored recipe (the cook's own `qty` / `unit`) and
   * costs from `getRecipeCost`, which prices FIFO against the batches that are
   * actually left. The card never does that arithmetic itself.
   */
  private async buildRecipeLookup(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    const menuItemId = asText(args.menuItemId);
    const item = await this.itemRepository.findOwnedItemById(
      userId,
      menuItemId,
    );
    const stored = item
      ? await this.recipeService.getRecipeByMenuItem(userId, menuItemId)
      : null;
    if (!item || !stored) {
      throw new NotFoundException('assistant.recipe_not_found');
    }
    const cost = await this.recipeService.getRecipeCost(userId, menuItemId, 1);
    const costOf = new Map(
      (cost.lines ?? []).map((line) => [line.inventoryItemId, line.totalCost]),
    );
    const names = new Map(
      (stored.ingredients ?? []).map((line) => [
        line.inventoryItemId,
        line.name,
      ]),
    );
    const ingredients = (stored.recipe?.ingredients ?? []).map((line) => ({
      label: names.get(line.inventoryItemId) || '',
      qty: asNumber(line.qty),
      unit: asText(line.unit),
      cost: costOf.get(line.inventoryItemId) ?? 0,
    }));
    return {
      report: buildRecipeLookupReport({
        itemName: asText(item.name),
        hasRecipe: ingredients.length > 0,
        ingredients,
        totalCost: asNumber(cost.totalCost),
      }),
      // The item and the pantry rows its recipe consumed: both are ids the
      // answer's cost was computed from.
      sourceIds: collectSourceIds({
        menuItemId,
        ingredients: stored.recipe?.ingredients,
      }),
    };
  }

  /**
   * One theme recommended out of what the owner named.
   *
   * A recommendation, never a change: `theme_apply` is the only route that
   * writes, and this card's whole purpose is to give the owner a choice to make.
   * The default is the product's own default rather than a guess of ours.
   */
  private buildThemeSuggestion(args: Record<string, unknown>): AssistantReport {
    const text = `${asText(args.cuisine)} ${asText(args.style)}`.toLowerCase();
    const recommended =
      THEME_KEYWORDS.find((entry) =>
        entry.words.some((word) => text.includes(word)),
      )?.theme ?? DEFAULT_MENU_THEME;
    return buildThemeSuggestionReport({ recommended });
  }

  // -------------------------------------------------------------- action drafts

  /**
   * The `price_update` proposal, with every price read from the stored row.
   *
   * W0-14: every `from`/`to` is read from the live row at proposal time. A
   * cached price is never a source — the owner could change it externally
   * between two proposals and the card must show the new number.
   *
   * The percentage is the only number the model contributes; `from` and `to`
   * are both computed here, so a model that hallucinates a price produces a
   * wrong percentage at worst, never a wrong absolute price.
   */
  private async buildPriceDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    const items = await this.targetItems(userId, args);
    const rows = this.priceRows(items, args).slice(0, MAX_ACTION_CHANGES);
    // The margin preview is slice A's own analysis, read once for the card:
    // the owner sees the impact of the proposed price, not just the new number.
    const margins = await this.readMarginPreview(userId);
    return buildPriceAction({
      args,
      rows: rows.map((row, index) => {
        const margin = margins.get(asId(items[index]._id));
        return {
          ...row,
          ...(margin?.costKnown ? { unitCost: margin.unitCost } : {}),
        };
      }),
    });
  }

  /**
   * Unit cost per item for the price proposal's margin preview.
   *
   * Slice A's numbers, so the card and the `menu_engineering` report can never
   * disagree about one item's margin. The preview additionally needs the
   * orders feature; a price proposal is a menu capability and still stands on
   * a plan without it, so the read degrades to no margin rows instead of
   * failing the proposal.
   */
  private async readMarginPreview(
    userId: string,
  ): Promise<Map<string, MenuEngineeringRow>> {
    try {
      const matrix = await this.reportsService.getMenuEngineering(userId, {});
      return new Map(matrix.rows.map((row) => [row.menuItemId, row]));
    } catch (error) {
      if (error instanceof PlanLimitExceededException) return new Map();
      throw error;
    }
  }

  /** The owner's snapshot, or `undefined` when it cannot be served (fail-open). */
  private async readSnapshot(userId: string) {
    try {
      return await this.contextService?.getSnapshot(userId);
    } catch {
      return undefined;
    }
  }

  /**
   * One shelf name from the cached snapshot, or `undefined`.
   *
   * `undefined` means "cannot serve from cache" and the caller reads the live
   * category tree instead — so a snapshot that never held the id, or no
   * snapshot at all, is a fallback, never a 404.
   */
  private async snapshotCategoryName(
    userId: string,
    categoryId: string,
  ): Promise<string | undefined> {
    if (!categoryId) return undefined;
    const snapshot = await this.readSnapshot(userId);
    return snapshot?.items.find((row) => row.categoryId === categoryId)
      ?.categoryName;
  }

  /**
   * The `menu_item` proposal, with its recipe resolved against the pantry.
   *
   * Resolution happens here and not at execute time so the owner sees, on the
   * card, which of the proposed ingredients already exist. The `args` handed to
   * the builder is the propose payload **verbatim**: rewriting it into the
   * execute shape server-side would put `create` — an owner answer — into a
   * model's mouth, and §2a payloads are exactly what the client re-sends.
   */
  private async buildMenuItemDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    const categoryName = await this.snapshotCategoryName(
      userId,
      asText(args.categoryId),
    );
    const category = categoryName
      ? { name: categoryName }
      : await this.requireOwnedCategory(userId, asText(args.categoryId));
    const proposed = this.readProposedRecipe(args);
    if (!proposed) {
      return buildMenuItemAction({ args, categoryName: category.name });
    }
    return buildMenuItemAction({
      args,
      categoryName: category.name,
      recipe: {
        suggested: proposed.suggested,
        reason: proposed.reason,
        ingredients: await this.resolveProposedIngredients(
          userId,
          proposed.ingredients,
        ),
      },
    });
  }

  /** The propose-time `recipe` (§2a), or `undefined` when there was none. */
  private readProposedRecipe(
    args: Record<string, unknown>,
  ): ProposedRecipe | undefined {
    const raw = args.recipe;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return undefined;
    }
    const recipe = raw as Record<string, unknown>;
    const rawIngredients = Array.isArray(recipe.ingredients)
      ? recipe.ingredients
      : [];
    return {
      suggested: recipe.suggested === true,
      reason: asText(recipe.reason),
      ingredients: rawIngredients.map((entry) => {
        const row = (entry ?? {}) as Record<string, unknown>;
        return {
          name: asText(row.name),
          qty: asNumber(row.qty),
          unit: asText(row.unit),
        };
      }),
    };
  }

  /**
   * Match each proposed ingredient against the pantry in ONE pass (§4).
   *
   * The whole pantry is read once and every name is matched in memory against
   * the trimmed stored name, case-insensitively. A query per ingredient would
   * make a 20-ingredient recipe twenty round trips inside one request, and the
   * numbers on the card would then come from different moments.
   *
   * A name that matches nothing is not an error and not rejected: the owner
   * decides whether that name becomes a new ingredient, which is why
   * `matched` exists at all.
   */
  private async resolveProposedIngredients(
    userId: string,
    entries: ProposedIngredient[],
  ): Promise<AssistantDraftRecipe['ingredients']> {
    if (entries.length === 0) return [];
    // Walk every page of the active pantry so an item sitting beyond the first
    // page is still matched (and never re-created as a duplicate on confirm).
    const byName = new Map<string, StockRow>();
    let page = 1;
    while (true) {
      const result = await this.inventoryService.listItems(userId, {
        includeInactive: false,
        pageNumber: page,
        pageSize: PANTRY_PAGE_SIZE,
      });
      const rows = (result?.items ?? []) as StockRow[];
      for (const row of rows) {
        const key = asText(row.name).trim().toLowerCase();
        if (key !== '' && !byName.has(key)) byName.set(key, row);
      }
      const total = result?.total;
      page++;
      if (rows.length === 0) break;
      if (rows.length < PANTRY_PAGE_SIZE) break;
      if (typeof total === 'number' && (page - 1) * PANTRY_PAGE_SIZE >= total)
        break;
    }
    return entries.map((entry) => {
      const row = byName.get(entry.name.trim().toLowerCase());
      return {
        name: entry.name,
        qty: entry.qty,
        unit: entry.unit,
        matched: !!row,
        inventoryItemId: row ? asId(row._id) : null,
        currentStock: row ? asNumber(row.currentStock) : 0,
        baseUnit: row ? asText(row.baseUnit) : '',
        // Zero on purpose: an item stores no unit price, the live FIFO cost
        // lives in its batches, and pricing each ingredient would be exactly
        // the per-ingredient query §4 forbids. `recipe_lookup` is where a real
        // cost is read.
        unitPrice: 0,
      };
    });
  }

  // -------------------------------------------------------------------- writes

  /**
   * Apply one confirmed `price_update`.
   *
   * Every resolved target is ownership-checked and priced before the first
   * write, which is the only failure a bad request can cause: one foreign id in
   * the middle of the list must not leave the earlier targets repriced and this
   * one untouched. Resolution itself stops at MAX_ACTION_CHANGES (#22), so a
   * 200-item category costs twenty item reads, not two hundred.
   *
   * Writes are capped at MAX_ACTION_CHANGES — the same bound the confirmation
   * card previews — so consent and blast radius are identical: confirming a
   * 20-line card can never reprice a 200-item category behind its back.
   *
   * The write itself belongs to `MenuService.repriceItems`: one owner-scoped
   * read proves every id, one transaction applies every price, one read proves
   * the stored values and only then are the caches retired. This method only
   * bounds and prices the targets and turns the proved rows into audit entries.
   */
  private async applyPriceUpdate(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    const items = await this.targetItems(userId, args);
    const writes = this.priceRows(items, args)
      .slice(0, MAX_ACTION_CHANGES)
      .map((row, index) => ({
        itemId: asId(items[index]._id),
        price: row.to,
      }));
    const repriced: RepricedItem[] = await this.menuService.repriceItems(
      userId,
      writes,
    );
    // The proof happened in the post-write read inside `repriceItems`; this
    // timestamp is taken immediately after it returns.
    const verifiedAt = new Date().toISOString();
    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const audits: WriteAudit[] = repriced.map((row) => {
      before[row.itemId] = row.before;
      after[row.itemId] = row.after;
      return {
        action: assistantAuditAction('price_update'),
        targetType: 'item',
        targetId: row.itemId,
        before: { price: row.before },
        after: { price: row.after },
      };
    });
    if (repriced.some((row) => !row.verified)) {
      // The transaction committed: keep the claim, keep the audit rows and
      // surface the mismatch as a 500 instead of asking for a duplicate write.
      return {
        ok: false,
        message: this.i18n.t('assistant.post_verify_failed'),
        audits,
        verifiedAt,
        before,
        after,
        failedAfterCommit: 'assistant.post_verify_failed',
      };
    }
    return this.executed(audits, verifiedAt, before, after);
  }

  /**
   * `menu_item`, with the recipe of §5 resolved and written after the item.
   *
   * The order is the whole rule: the item exists first (a recipe has no
   * `menuItemId` to hang off before then), the ingredients are resolved in the
   * order the client sent them, and `upsertRecipe` is called exactly once with
   * the complete list. A rejected ingredient therefore leaves NO recipe row —
   * the item stands alone and the result is a partial, never a false success.
   *
   * `image` is optional end to end: the assistant cannot upload a file, so an
   * item it creates has none until the owner adds one.
   */
  private async createMenuItem(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    const categoryId = asText(args.categoryId);
    const name = asText(args.name).trim();
    const price = asNumber(args.price);
    const available =
      args.available === undefined ? true : args.available === true;
    // The item write goes through the module that owns the plan gate, the slug
    // and the image rules. No recipe here: createItemCore never applies one.
    const created = await this.menuService.createItemCore(userId, {
      categoryId,
      name,
      description: asText(args.description).trim(),
      price,
      available,
      image: asText(args.image).trim(),
    } as never);

    // The item is already committed here. Its audit row is built BEFORE the
    // proof so a proof failure can still leave a trace and keep the claim.
    const menuItemId = asId(created.id);
    const verifiedAt = new Date().toISOString();
    const before = { name: null, price: null, categoryId };
    const after = { name, price, categoryId };
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('menu_item'),
        targetType: 'item',
        targetId: menuItemId,
        before,
        after,
      },
    ];
    const result = {
      before: { name: null, price: null },
      after: { name, price },
    };
    const failedProof = (): WriteResult => ({
      ok: false,
      message: this.i18n.t('assistant.post_verify_failed'),
      audits,
      verifiedAt,
      ...result,
      failedAfterCommit: 'assistant.post_verify_failed',
    });

    // Post-write owner-scoped re-read: an item the owner cannot see, or one
    // whose name/price does not match the confirmation, is never a success.
    const verified = menuItemId
      ? await this.itemRepository.findOwnedItemById(userId, menuItemId)
      : null;
    if (
      !verified ||
      asText(verified.name) !== name ||
      asNumber(verified.price) !== price ||
      asText(verified.categoryId) !== categoryId ||
      verified.available !== available
    ) {
      return failedProof();
    }

    const recipe = this.readExecuteRecipe(args.recipe);
    if (!recipe || recipe.create !== true) {
      return this.executed(audits, verifiedAt, result.before, result.after);
    }

    const createdIngredientIds: string[] = [];
    try {
      const ingredients = await this.resolveExecuteIngredients(
        userId,
        recipe,
        audits,
        createdIngredientIds,
      );
      const written = await this.recipeService.upsertRecipe(userId, {
        menuItemId,
        ingredients,
        // §2b carries no note field, so there is nothing to write here.
        notes: '',
      });
      audits.push({
        action: assistantAuditAction('recipe_upsert'),
        targetType: 'assistant',
        targetId: menuItemId,
      });
      for (const createdId of createdIngredientIds) {
        audits.push({
          action: assistantAuditAction('inventory_create'),
          targetType: 'inventory',
          targetId: createdId,
        });
      }
      // A recipe call that returns no id wrote nothing we can prove. The item
      // and its recipe step are already committed: keep the claim and audits.
      if (!written?.recipeId) return failedProof();
      return this.executed(audits, verifiedAt, result.before, result.after);
    } catch {
      // Roll back any pantry items created for this recipe so a failed
      // execution leaves no orphan ingredients behind (#574).
      for (const createdId of createdIngredientIds) {
        try {
          await this.inventoryService.deleteItem(userId, createdId);
        } catch {
          // Best-effort rollback; the audit trail still records the attempt.
        }
      }
      // Everything after the item create is a partial: the item stands, is
      // audited once, and the proposal stays claimed. A repeat of this actionId
      // replays the applied change; the recipe is finished from the stored item
      // through the ordinary menu editor, not by re-running this proposal.
      return {
        ok: false,
        message: this.i18n.t('assistant.action_partial'),
        audits,
        verifiedAt,
        ...result,
        partial: { step: 'recipe', itemId: menuItemId },
      };
    }
  }

  /** The execute-time `recipe` (§2b), or `undefined` when there was none. */
  private readExecuteRecipe(raw: unknown): ExecuteRecipe | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return undefined;
    }
    const recipe = raw as Record<string, unknown>;
    const rows = Array.isArray(recipe.ingredients) ? recipe.ingredients : [];
    return {
      create: recipe.create === true,
      ingredients: rows.map((entry) => {
        const row = (entry ?? {}) as Record<string, unknown>;
        const id = asText(row.inventoryItemId);
        return {
          name: asText(row.name),
          qty: asNumber(row.qty),
          unit: asText(row.unit),
          ...(id ? { inventoryItemId: id } : {}),
          ...(!id ? { createIfMissing: row.createIfMissing === true } : {}),
        };
      }),
    };
  }

  /**
   * Every ingredient, in the order the client sent it (§5.2).
   *
   * A resolved id is re-proven here rather than trusted from the card: the card
   * may be minutes old, and a foreign id must be a 404 before any write.
   *
   * A name the owner did not approve for creation has no answer — neither an
   * id nor a tick — and that is `assistant.recipe_ingredient_missing`, thrown
   * here so the recipe is never written for a rejected list.
   */
  private async resolveExecuteIngredients(
    userId: string,
    recipe: ExecuteRecipe,
    audits?: WriteAudit[],
    createdIngredientIds?: string[],
  ): Promise<{ inventoryItemId: string; qty: number; unit: string }[]> {
    const resolved: {
      inventoryItemId: string;
      qty: number;
      unit: string;
    }[] = [];
    for (const entry of recipe.ingredients) {
      if (entry.inventoryItemId) {
        await this.requireOwnedInventoryItem(userId, entry.inventoryItemId);
        resolved.push({
          inventoryItemId: entry.inventoryItemId,
          qty: entry.qty,
          unit: entry.unit,
        });
        continue;
      }
      if (entry.createIfMissing === true) {
        const created = await this.inventoryService.createItem(userId, {
          name: entry.name.trim(),
          unit: entry.unit,
        });
        const createdId = asId(created?._id) || asId(created?.id);
        if (createdId) {
          createdIngredientIds?.push(createdId);
        }
        resolved.push({
          inventoryItemId: createdId,
          qty: entry.qty,
          unit: entry.unit,
        });
        continue;
      }
      throw new BadRequestException('assistant.recipe_ingredient_missing');
    }
    return resolved;
  }

  /** `menu_create` — through the menu module, so the slug and the plan gate are its own. */
  private async createMenu(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    const created = await this.menuService.createMenu(userId, {
      name: asText(args.name).trim(),
      ...(args.theme !== undefined ? { theme: asText(args.theme) } : {}),
      ...(args.description !== undefined
        ? { description: asText(args.description).trim() }
        : {}),
      ...(args.defaultLanguage !== undefined
        ? { defaultLanguage: asText(args.defaultLanguage) }
        : {}),
    } as never);
    return this.executed(
      [
        {
          action: assistantAuditAction('menu_create'),
          targetType: 'menu',
          targetId: created?.id ?? '',
        },
      ],
      new Date().toISOString(),
    );
  }

  /** `category_create` — inside a menu this owner is proven to hold. */
  private async createCategory(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    const menuId = asText(args.menuId);
    const name = asText(args.name).trim();
    await this.requireOwnedMenu(userId, menuId);
    const tree = await this.menuService.createCategory(userId, {
      menuId,
      name,
    } as never);
    // Use the id of the category the menu module actually created; an empty
    // id means the module returned no tree, never a made-up UUID.
    const createdId =
      tree?.categories?.find((row) => row.name === name)?.id ?? '';
    return this.executed(
      [
        {
          action: assistantAuditAction('category_create'),
          targetType: 'category',
          targetId: createdId,
        },
      ],
      new Date().toISOString(),
    );
  }

  /** `theme_apply` — one menu, one theme, the same ownership proof. */
  private async applyTheme(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    const menuId = asText(args.menuId);
    await this.requireOwnedMenu(userId, menuId);
    await this.menuService.updateMenu(userId, {
      id: menuId,
      theme: asText(args.theme),
    } as never);
    return this.executed(
      [
        {
          action: assistantAuditAction('theme_apply'),
          targetType: 'menu',
          targetId: menuId,
        },
      ],
      new Date().toISOString(),
    );
  }

  /** `inventory_create` — the base unit is derived in the inventory module. */
  private async createIngredient(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    const created = await this.inventoryService.createItem(userId, {
      name: asText(args.name).trim(),
      unit: asText(args.unit),
      ...(args.minStock !== undefined
        ? { minStock: asNumber(args.minStock) }
        : {}),
      ...(args.description !== undefined
        ? { description: asText(args.description).trim() }
        : {}),
    });
    return this.executed(
      [
        {
          action: assistantAuditAction('inventory_create'),
          targetType: 'inventory',
          targetId: asId(created?._id) || asId(created?.id),
        },
      ],
      new Date().toISOString(),
    );
  }

  /** `stock_in` — `unitPrice` is the price of ONE `unit`, as the schema says. */
  private async recordStockIn(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    const itemId = asText(args.itemId);
    await this.requireOwnedInventoryItem(userId, itemId);
    await this.inventoryService.stockIn(userId, {
      itemId,
      qty: asNumber(args.qty),
      unit: asText(args.unit),
      unitPrice: asNumber(args.unitPrice),
      ...(args.batchNumber !== undefined
        ? { batchNumber: asText(args.batchNumber) }
        : {}),
      ...(args.expiryDate !== undefined
        ? { expiryDate: asText(args.expiryDate) }
        : {}),
    });
    return this.executed(
      [
        {
          action: assistantAuditAction('stock_in'),
          targetType: 'inventory',
          targetId: itemId,
        },
      ],
      new Date().toISOString(),
    );
  }

  /** `stock_adjust` — a signed correction; negative consumes through FIFO. */
  private async adjustStock(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    const itemId = asText(args.itemId);
    await this.requireOwnedInventoryItem(userId, itemId);
    await this.inventoryService.adjust(userId, {
      itemId,
      delta: asNumber(args.delta),
      unit: asText(args.unit),
      ...(args.unitCost !== undefined
        ? { unitCost: asNumber(args.unitCost) }
        : {}),
      ...(args.notes !== undefined ? { notes: asText(args.notes) } : {}),
    });
    return this.executed(
      [
        {
          action: assistantAuditAction('stock_adjust'),
          targetType: 'inventory',
          targetId: itemId,
        },
      ],
      new Date().toISOString(),
    );
  }

  /** One write's answer. The envelope message key is chosen in `execute`. */
  private executed(
    audits: WriteAudit[],
    verifiedAt: string,
    before?: Record<string, unknown>,
    after?: Record<string, unknown>,
  ): WriteResult {
    return {
      ok: true,
      message: this.i18n.t('assistant.action_executed'),
      audits,
      verifiedAt,
      ...(before ? { before } : {}),
      ...(after ? { after } : {}),
    };
  }

  // ------------------------------------------------------------------- targets

  /**
   * Every menu item a `price_update` names, each one proven to belong to the
   * owner. `itemIds` and `categoryId` are additive and de-duplicated, so naming
   * the same item twice still prices it once.
   *
   * Resolution stops at MAX_ACTION_CHANGES (#22): the card previews and the
   * write applies exactly that many, so hydrating the rest was one populated
   * item read per id only to slice them away. Insertion order (explicit ids,
   * then category, then query) is what the old slice kept.
   */
  private async targetItems(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<PopulatedItem[]> {
    const ids = new Set<string>();
    for (const id of Array.isArray(args.itemIds) ? args.itemIds : []) {
      if (typeof id === 'string' && id !== '') ids.add(id);
    }
    const categoryId = asText(args.categoryId);
    if (categoryId) {
      const category = await this.requireOwnedCategory(userId, categoryId);
      for (const item of category.items ?? []) ids.add(item.id);
    }

    const query = asText(args.query).trim().toLowerCase();
    if (query) {
      // Resolve a free-text name to ids, so the owner never has to hand over
      // an id. Categories whose name (or any translation) matches win and take
      // all of their items; items matching by name are added from the rest.
      const { items: menus } = await this.menuRepository.findMenusByUserId(
        userId,
        { limit: MAX_MENUS_SCANNED },
      );
      const trees: MenuResponse[] = [];
      for (const menu of menus ?? []) {
        const tree = await this.menuRepository.findMenuById(menu.id);
        if (tree && tree.userId === userId) trees.push(tree);
      }
      const matchingCategories = new Set<string>();
      for (const tree of trees) {
        for (const category of tree.categories ?? []) {
          const names = [
            category.name,
            ...(category.translations ?? []).map((t) => t.name ?? ''),
          ];
          if (names.some((name) => name.toLowerCase().includes(query))) {
            matchingCategories.add(category.id);
          }
        }
      }
      for (const tree of trees) {
        for (const category of tree.categories ?? []) {
          if (matchingCategories.has(category.id)) {
            for (const item of category.items ?? []) ids.add(item.id);
          } else {
            for (const item of category.items ?? []) {
              const names = [
                item.name,
                ...(item.translations ?? []).map((t) => t.name ?? ''),
              ];
              if (names.some((name) => name.toLowerCase().includes(query))) {
                ids.add(item.id);
              }
            }
          }
        }
      }
    }

    if (ids.size === 0) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }

    // Ownership is checked for every proposed id, not just the first
    // MAX_ACTION_CHANGES: a foreign id smuggled past the cap must still be
    // rejected (menu.item_not_found) instead of silently ignored.
    const owned: PopulatedItem[] = [];
    for (const id of [...ids]) {
      const item = await this.itemRepository.findOwnedItemById(userId, id);
      // A foreign item is reported as absent, never as forbidden: telling a
      // model or an owner that an id exists elsewhere is a leak, and telling
      // them it exists is not needed either.
      if (!item) throw new NotFoundException('menu.item_not_found');
      owned.push(item);
    }
    return owned.slice(0, MAX_ACTION_CHANGES);
  }

  /**
   * `from`/`to` for every target, in the order the targets were resolved.
   *
   * `from` is always the stored price, read at this moment: the draft the owner
   * looked at may have been built minutes ago against a different number.
   */
  private priceRows(
    items: PopulatedItem[],
    args: Record<string, unknown>,
  ): { label: string; from: number; to: number }[] {
    const percent = asNumber(args.percent);
    const factor =
      args.direction === 'decrease' ? 1 - percent / 100 : 1 + percent / 100;
    return items.map((item) => ({
      label: asText(item.name),
      from: asNumber(item.price),
      // A price below zero is nonsense and would break every total in the
      // product, so the floor is zero rather than the arithmetic result.
      to: Math.max(0, Math.round(asNumber(item.price) * factor)),
    }));
  }

  /**
   * The category behind a `categoryId`, proven to be this owner's.
   *
   * Ownership is re-checked on the populated tree and not only on the menu list,
   * so a repository that ever returned another owner's menu could not hand this
   * write to a foreign category.
   */
  private async requireOwnedCategory(
    userId: string,
    categoryId: string,
  ): Promise<MenuResponse['categories'][number]> {
    const { items: menus } = await this.menuRepository.findMenusByUserId(
      userId,
      { limit: MAX_MENUS_SCANNED },
    );
    for (const menu of menus ?? []) {
      const tree = await this.menuRepository.findMenuById(menu.id);
      if (!tree || tree.userId !== userId) continue;
      const category = tree.categories?.find((row) => row.id === categoryId);
      if (category) return category;
    }
    throw new NotFoundException('menu.category_not_found');
  }

  /**
   * The menu behind a `menuId`, proven to be this owner's.
   *
   * The emptiness check comes first and it is the one place that reads the
   * owner's menu list: an owner who has created no menu at all cannot be told
   * "menu not found" for an id their model invented, because the answer they
   * need is "create one first". Past that point every absence is the ordinary
   * `menu.menu_not_found` 404, which is also what a foreign id gets.
   */
  private async requireOwnedMenu(
    userId: string,
    menuId: string,
  ): Promise<MenuResponse> {
    const { items } = await this.menuService.getMenusByUserId(userId, {
      pageNumber: 1,
      pageSize: 1,
    } as never);
    if ((items ?? []).length === 0) {
      throw new NotFoundException('assistant.no_menus_yet');
    }
    // `MenuService.getMenuById` re-checks `userId` on the tree and throws
    // `menu.menu_not_found`, so a foreign id is absent and never forbidden.
    return await this.menuService.getMenuById(userId, menuId);
  }

  /**
   * The pantry row behind an `itemId`, proven to be this owner's.
   *
   * `getItemDetail` is the inventory module's own ownership check and answers
   * `inventory.item_not_found`; the assistant translates that into its own key
   * so the three inventory tools report one consistent error, exactly as
   * `ExecuteAssistantDto` documents them. Every other failure propagates
   * untouched — a database error must not be dressed up as a 404.
   *
   * This re-reads what `stockIn` / `adjust` will read again: it is the price of
   * proving the id before the write rather than after it. The detail is
   * returned so a proposal can label the row with its stored name instead of
   * its UUID.
   */
  private async requireOwnedInventoryItem(
    userId: string,
    itemId: string,
  ): Promise<Awaited<ReturnType<InventoryService['getItemDetail']>>> {
    try {
      return await this.inventoryService.getItemDetail(userId, itemId);
    } catch (err) {
      if (err instanceof NotFoundException) {
        throw new NotFoundException('assistant.inventory_item_not_found');
      }
      throw err;
    }
  }
}
