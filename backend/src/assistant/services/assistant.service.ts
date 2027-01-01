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
  ASSISTANT_TOOLS,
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
  redactForModel,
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
import { KnowledgeService } from '../../knowledge/knowledge.service';
import { capabilityPlatforms } from '../../knowledge/knowledge-catalog';
import {
  distinctiveKnowledgeTokens,
  knowledgeTokens,
} from '../../knowledge/knowledge-chunking';
import { TableService } from '../../table/services/table.service';
import { ReservationService } from '../../table/services/reservation.service';
import { EmployeeService } from '../../employee/services/employee.service';
import { CashRegisterService } from '../../employee/services/cash-register.service';
import { ShiftService } from '../../employee/services/shift.service';
import { ExpenseService } from '../../expense/services/expense.service';
import { ComplaintService } from '../../complaint/services/complaint.service';
import { RatingsService } from '../../ratings/services/ratings.service';
import { SubscriptionService } from '../../subscription/services/subscription.service';
import { PurchaseOrderService } from '../../inventory/services/purchase-order.service';
import { SupplierService } from '../../inventory/services/supplier.service';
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
  ASSISTANT_CARD_LABELS,
  ASSISTANT_TOOL_HANDLERS,
  ASSISTANT_TOOL_RESULT_MAX_CHARS,
  ASSISTANT_UPSTREAM_TOOLS,
  AssistantActionDraft,
  AssistantActionProposal,
  AssistantDraftRecipe,
  AssistantReadToolName,
  AssistantActionChange,
  AssistantReport,
  AssistantReportMetric,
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
  changeRow,
  parseDisabledTools,
  selectToolsForPrompt,
  shareRowsOf,
  simpleAction,
  simpleReport,
  themeLabelOf,
  canonicalArgsHash,
  canonicalRecipeHash,
  customerInsightInputFromReport,
  INVENTORY_SEARCH_ROW_LIMIT,
  isAssistantTool,
  isExecutableAssistantTool,
  parseToolCall,
  readUpstreamReply,
  recipeTriples,
  salesReportInputFromOverview,
  stockReportInputFromOverview,
  validateExecuteArgs,
  validateToolArgs,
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
    // Expansion domains (سند §۳), appended last and optional so manual
    // constructions keep working; AssistantModule imports their modules, so
    // DI always supplies them in the app. Order: knowledge, table,
    // reservation, employee, cash register, shift, expense, complaint,
    // ratings, subscription, purchase order, supplier.
    @Optional() private readonly knowledgeService?: KnowledgeService,
    @Optional() private readonly tableService?: TableService,
    @Optional() private readonly reservationService?: ReservationService,
    @Optional() private readonly employeeService?: EmployeeService,
    @Optional() private readonly cashRegisterService?: CashRegisterService,
    @Optional() private readonly shiftService?: ShiftService,
    @Optional() private readonly expenseService?: ExpenseService,
    @Optional() private readonly complaintService?: ComplaintService,
    @Optional() private readonly ratingsService?: RatingsService,
    @Optional() private readonly subscriptionService?: SubscriptionService,
    @Optional() private readonly purchaseOrderService?: PurchaseOrderService,
    @Optional() private readonly supplierService?: SupplierService,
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
    const startedAt = Date.now();
    const requestId = randomUUID();
    const disabled = this.disabledTools();
    // Follow-ups («همون مورد») carry their keywords in earlier turns: classify
    // on the prompt plus the replayed user history, not the prompt alone.
    const historyText = (dto.history ?? [])
      .filter((turn) => turn.role === 'user')
      .map((turn) => turn.text)
      .join(' ');
    const presented = selectToolsForPrompt(
      `${dto.prompt} ${historyText}`,
      disabled,
    );

    // Clarification resume (سند §۵): the owner's pick continues the exact
    // interrupted call — no model round-trip, no re-asking, and still no
    // write: a resumed write only proposes, execute confirms as always.
    if (dto.clarification) {
      return this.resumeClarification(userId, conversation.id, dto, {
        startedAt,
        requestId,
        disabled,
      });
    }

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
    // A help/capability lookup with no strictly-relevant guide (tie or zero
    // distinctive-token score) is suppressed: it produces no card and no
    // evidence, which must never be mistaken for an empty upstream answer.
    let suppressedGuide = false;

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
        await this.callUpstream(settings, messages, remaining, presented),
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
        // report title below is its text. A suppressed guide attached nothing
        // either, but that is an honest abstention (template below), not a
        // broken upstream.
        if (!draft.text && reports.length === 0 && !suppressedGuide) {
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
        // سند §۵/§۷: only the tools offered for this prompt (grouping) and
        // not operator-disabled may run. Anything else is data the model
        // learns from, never an execution.
        if (disabled.has(tool) || !presented.includes(tool)) {
          executed.push({
            call,
            content: JSON.stringify({
              error: disabled.has(tool) ? 'tool_disabled' : 'tool_not_offered',
              tool,
            }),
          });
          toolSteps++;
          continue;
        }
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
            await this.storeAssistantTurn(
              userId,
              conversation.id,
              draft,
              {
                lastIntent: tool,
              },
              {
                startedAt,
                requestId,
                pendingIntent: error.pending as
                  | Record<string, unknown>
                  | undefined,
              },
            );
            return draft;
          }
          // W0-13: a tool the owner's plan does not enable is one unavailable
          // capability, not a failed question. Answer in prose, keep the thread.
          if (!(error instanceof PlanLimitExceededException)) throw error;
          draft.report = undefined;
          draft.text = this.i18n.t('assistant.tool_not_available_on_plan');
          this.finalizeEvidence(draft, evidence, reports);
          await this.storeAssistantTurn(
            userId,
            conversation.id,
            draft,
            {
              lastIntent: tool,
            },
            { startedAt, requestId },
          );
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
          await this.storeAssistantTurn(
            userId,
            conversation.id,
            draft,
            {
              lastIntent,
              entities,
            },
            { startedAt, requestId },
          );
          return draft;
        }

        if (outcome.noRelevantGuide || !outcome.report) {
          // No strictly-relevant guide: no card, no evidence, no grounding
          // for this tool — an irrelevant guide must never become evidence.
          // The model is told to ask one clarifying question (ambiguous
          // intent) or state the limitation (clear intent, no source) and
          // never invent a path/access/role/plan state. Other tools in the
          // same turn are unaffected.
          suppressedGuide = true;
          executed.push({
            call,
            content: JSON.stringify({
              error: 'no_relevant_guide',
              instruction: ASSISTANT_CARD_LABELS.noRelevantGuideInstruction,
            }),
          });
          toolSteps++;
          continue;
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
        // Knowledge hits cite the document chunk itself (سند §۲), not the tool.
        for (const hit of outcome.documentHits ?? []) {
          if (evidence.length >= ASSISTANT_EVIDENCE_MAX) break;
          evidence.push(
            buildEvidence({
              index: evidence.length,
              tool,
              kind: 'document',
              sourcePath: hit.sourcePath,
              chunkId: hit.chunkId,
              rowCount: 1,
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
    if (suppressedGuide && reports.length === 0 && !draft.text) {
      // The suppressed guide was the only thing this turn read and the model
      // wrote nothing: ask which section was meant instead of leaving the
      // owner an empty answer. Model prose, when there is any, is kept.
      draft.text = ASSISTANT_CARD_LABELS.noRelevantGuideClarify;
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
    await this.storeAssistantTurn(
      userId,
      conversation.id,
      draft,
      {
        ...(lastIntent ? { lastIntent } : {}),
        ...(entities.length > 0 ? { entities } : {}),
        ...(draft.report
          ? { numbers: memoryNumbersFromMetrics(draft.report.metrics) }
          : {}),
      },
      { startedAt, requestId },
    );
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
    telemetry: {
      startedAt?: number;
      requestId?: string;
      pendingIntent?: Record<string, unknown> | null;
    } = {},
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
      // Grounded-answer persistence (سند §۵): a reloaded thread re-renders
      // the same clarification choices, evidence and verdict it showed live.
      ...(draft.clarification
        ? {
            clarification: draft.clarification as unknown as Record<
              string,
              unknown
            >,
          }
        : {}),
      ...(draft.evidence
        ? { evidence: draft.evidence as unknown as unknown[] }
        : {}),
      ...(draft.grounding
        ? { grounding: draft.grounding as unknown as Record<string, unknown> }
        : {}),
      ...(draft.truncated ? { truncated: true } : {}),
      ...(telemetry.pendingIntent
        ? { pendingIntent: telemetry.pendingIntent }
        : {}),
      // Per-turn telemetry (سند §۷) — ids and counts only, never raw prompts.
      ...(telemetry.requestId ? { requestId: telemetry.requestId } : {}),
      ...(draft.model ? { modelName: draft.model } : {}),
      ...(memoryUpdate.lastIntent ? { toolName: memoryUpdate.lastIntent } : {}),
      ...(draft.usage
        ? {
            promptTokens: draft.usage.promptTokens,
            completionTokens: draft.usage.completionTokens,
          }
        : {}),
      ...(telemetry.startedAt !== undefined
        ? { latencyMs: Math.max(0, Date.now() - telemetry.startedAt) }
        : {}),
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

  /** `ASSISTANT_DISABLED_TOOLS` parsed fresh per question (سند §۷ kill-switch). */
  private disabledTools(): ReadonlySet<string> {
    return parseDisabledTools(
      this.config.get<string>('ASSISTANT_DISABLED_TOOLS'),
    );
  }

  /**
   * Resume an interrupted call from the owner's clarification pick (سند §۵).
   *
   * The stored card is re-validated end to end: same thread, unexpired, the
   * picked option is one the card offered, and the pending intent names a
   * known tool. Anything else is `assistant.clarification_expired` — a stale
   * choice is re-asked, never guessed. The resumed id fills exactly the
   * argument the resolver could not, the name key it came from is dropped,
   * and the tool then runs through the normal propose/read paths.
   */
  private async resumeClarification(
    userId: string,
    conversationId: string,
    dto: MessageAssistantDto,
    telemetry: {
      startedAt: number;
      requestId: string;
      disabled: ReadonlySet<string>;
    },
  ): Promise<AssistantMessageResponse> {
    const pick = dto.clarification as NonNullable<
      MessageAssistantDto['clarification']
    >;
    const found = await this.conversationService.findClarification(
      userId,
      conversationId,
      pick.id,
    );
    const expiresAt = epochOf(found?.clarification.expiresAt);
    const options = Array.isArray(found?.clarification.options)
      ? (found.clarification.options as unknown as Record<string, unknown>[])
      : [];
    const pending = found?.pendingIntent;
    const pendingArgs =
      pending && typeof pending.args === 'object' && pending.args !== null
        ? (pending.args as Record<string, unknown>)
        : null;
    const toolName = pending ? asText(pending.tool) : '';
    const argName = pending ? asText(pending.arg) : '';
    if (
      !found ||
      !Number.isFinite(expiresAt) ||
      expiresAt <= Date.now() ||
      !pending ||
      !pendingArgs ||
      !argName ||
      !options.some((option) => asText(option.id) === pick.optionId) ||
      !isAssistantTool(toolName) ||
      telemetry.disabled.has(toolName)
    ) {
      throw new BadRequestException('assistant.clarification_expired');
    }
    const tool = toolName;
    const resumedArgs: Record<string, unknown> = { ...pendingArgs };
    if (pending.appendToItemIds === true) {
      const ids = Array.isArray(resumedArgs.itemIds)
        ? [...(resumedArgs.itemIds as unknown[])]
        : [];
      if (!ids.includes(pick.optionId)) ids.push(pick.optionId);
      resumedArgs.itemIds = ids;
    } else {
      resumedArgs[argName] = pick.optionId;
    }
    // The name the owner originally said has done its job; the resolved id
    // replaces it so the draft/execute args carry ids only.
    const NAME_KEY_FOR_ARG: Record<string, string[]> = {
      menuItemId: ['itemName'],
      itemId: ['itemName'],
      categoryId: ['categoryName'],
      menuId: ['menuName'],
      tableId: ['tableLabel'],
      registerId: ['registerName'],
      supplierId: ['supplierName'],
      employeeId: ['employeeName'],
      orderId: ['orderNumber', 'customerName'],
      reservationId: ['customerName'],
      complaintId: ['complaintType'],
    };
    if (pending.appendToItemIds !== true) {
      for (const key of NAME_KEY_FOR_ARG[argName] ?? []) {
        delete resumedArgs[key];
      }
    } else {
      delete resumedArgs.itemName;
    }
    validateToolArgs(tool, resumedArgs);

    const draft: AssistantMessageResponse = {
      conversationId,
      text: '',
    };
    const evidence: AssistantEvidence[] = [];
    let outcome: Awaited<ReturnType<AssistantService['runTool']>>;
    try {
      outcome = await this.runTool(userId, tool, resumedArgs);
    } catch (error) {
      if (error instanceof AssistantAmbiguousTargetError) {
        // A second ambiguity (another name in the same call): answer with
        // the new card and its own pending intent, never a silent retry.
        draft.text = this.i18n.t('assistant.ambiguous_target');
        draft.clarification = buildClarification(
          error.matches,
          draft.text,
        ) as AssistantMessageResponse['clarification'];
        await this.storeAssistantTurn(
          userId,
          conversationId,
          draft,
          {
            lastIntent: tool,
          },
          {
            ...telemetry,
            pendingIntent: error.pending as Record<string, unknown> | undefined,
          },
        );
        return draft;
      }
      if (!(error instanceof PlanLimitExceededException)) throw error;
      draft.text = this.i18n.t('assistant.tool_not_available_on_plan');
      await this.storeAssistantTurn(
        userId,
        conversationId,
        draft,
        {
          lastIntent: tool,
        },
        telemetry,
      );
      return draft;
    }

    if (outcome.kind === 'write') {
      draft.action = { ...outcome.action, actionId: randomUUID() };
      draft.text = outcome.action.title;
      await this.storeAssistantTurn(
        userId,
        conversationId,
        draft,
        {
          lastIntent: tool,
          entities: memoryEntitiesFromArgs(pendingArgs, resumedArgs),
        },
        telemetry,
      );
      return draft;
    }
    if (outcome.noRelevantGuide || !outcome.report) {
      // Unreachable today: help tools never raise AssistantAmbiguousTargetError, so no clarification can resume into this branch; kept for type safety.
      // A suppressed guide read nothing: no card and no evidence may be
      // attached to this turn, only the clarifying question.
      draft.text = ASSISTANT_CARD_LABELS.noRelevantGuideClarify;
      await this.storeAssistantTurn(
        userId,
        conversationId,
        draft,
        {
          lastIntent: tool,
          entities: memoryEntitiesFromArgs(pendingArgs, resumedArgs),
        },
        telemetry,
      );
      return draft;
    }
    const report = outcome.report;
    draft.report = report;
    draft.text = report.title;
    evidence.push(
      buildEvidence({
        index: 0,
        tool,
        args: resumedArgs,
        sourceIds: outcome.sourceIds,
        rowCount: report.totalRows ?? report.rows?.length ?? 0,
        window: this.evidenceWindow(resumedArgs),
      }),
    );
    this.finalizeEvidence(draft, evidence, [report]);
    await this.storeAssistantTurn(
      userId,
      conversationId,
      draft,
      {
        lastIntent: tool,
        entities: memoryEntitiesFromArgs(pendingArgs, resumedArgs),
        numbers: memoryNumbersFromMetrics(report.metrics),
      },
      telemetry,
    );
    return draft;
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
    // سند §۷: an operator-disabled capability stops at execute too — a stale
    // card must not write while its tool is switched off.
    if (this.disabledTools().has(dto.tool)) {
      throw new BadRequestException('assistant.tool_disabled');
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
      result = await this.runWrite(userId, tool, args, requestId);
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
    requestId?: string,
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
      case 'item_update':
        return this.applyItemUpdate(userId, args);
      case 'menu_update':
        return this.applyMenuUpdate(userId, args);
      case 'category_update':
        return this.applyCategoryUpdate(userId, args);
      case 'recipe_upsert':
        return this.applyRecipeUpsert(userId, args);
      case 'order_status':
        return this.applyOrderStatus(userId, args, requestId);
      case 'table_create':
        return this.applyTableCreate(userId, args);
      case 'table_update':
        return this.applyTableUpdate(userId, args);
      case 'reservation_create':
        return this.applyReservationCreate(userId, args);
      case 'reservation_move':
        return this.applyReservationMove(userId, args);
      case 'purchase_order_create':
        return this.applyPurchaseCreate(userId, args);
      case 'purchase_order_approve':
        return this.applyPurchaseApprove(userId, args);
      case 'purchase_receive':
        return this.applyPurchaseReceive(userId, args);
      case 'cash_register_create':
        return this.applyRegisterCreate(userId, args);
      case 'cash_register_update':
        return this.applyRegisterUpdate(userId, args);
      case 'shift_start':
        return this.applyShiftStart(userId, args);
      case 'shift_end':
        return this.applyShiftEnd(userId, args);
      case 'expense_create':
        return this.applyExpenseCreate(userId, args);
      case 'expense_update':
        return this.applyExpenseUpdate(userId, args);
      case 'complaint_reply':
        return this.applyComplaintReply(userId, args);
      case 'rating_visibility':
        return this.applyRatingVisibility(userId, args);
      case 'employee_register_assign':
        return this.applyEmployeeAssign(userId, args, requestId);
      case 'debt_settle':
        return this.applyDebtSettle(userId, args);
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
    // سند §۷/D1: the copy the MODEL reads is redacted (no phone/email/address/
    // credential keys at any depth); the card the owner sees keeps display
    // names. Tool outputs are data, never instructions (system prompt).
    const raw = JSON.stringify(redactForModel(report));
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
      parts.push(report.title, report.period ?? '', report.footer ?? '');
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
    presented: readonly string[] = ASSISTANT_TOOLS,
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
          tools: ASSISTANT_UPSTREAM_TOOLS.filter((tool) =>
            presented.includes(tool.function.name),
          ),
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
    | {
        kind: 'read';
        /** Absent only when `noRelevantGuide` is set (suppressed help tool). */
        report?: AssistantReport;
        sourceIds: string[];
        documentHits?: { sourcePath: string; chunkId: string }[];
        noRelevantGuide?: boolean;
      }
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
      case 'item_update':
        return this.buildItemUpdateDraft(userId, args);
      case 'menu_update':
        return this.buildMenuUpdateDraft(userId, args);
      case 'category_update':
        return this.buildCategoryUpdateDraft(userId, args);
      case 'recipe_upsert':
        return this.buildRecipeUpsertDraft(userId, args);
      case 'order_status':
        return this.buildOrderStatusDraft(userId, args);
      case 'table_create':
        return this.buildTableCreateDraft(userId, args);
      case 'table_update':
        return this.buildTableUpdateDraft(userId, args);
      case 'reservation_create':
        return this.buildReservationCreateDraft(userId, args);
      case 'reservation_move':
        return this.buildReservationMoveDraft(userId, args);
      case 'purchase_order_create':
        return this.buildPurchaseCreateDraft(userId, args);
      case 'purchase_order_approve':
        return this.buildPurchaseApproveDraft(userId, args);
      case 'purchase_receive':
        return this.buildPurchaseReceiveDraft(userId, args);
      case 'cash_register_create':
        return simpleAction({
          tool: 'cash_register_create',
          title: ASSISTANT_CARD_LABELS.registerCreated,
          description:
            'پس از تأیید شما، این صندوق برای کسب‌وکار شما ساخته می‌شود.',
          changes: [
            { label: ASSISTANT_CARD_LABELS.name, to: asText(args.name) },
            ...(args.location != null
              ? [{ label: 'موقعیت', to: asText(args.location) }]
              : []),
          ],
          args,
        });
      case 'cash_register_update':
        return this.buildRegisterUpdateDraft(userId, args);
      case 'shift_start':
        return this.buildShiftStartDraft(userId, args);
      case 'shift_end':
        return this.buildShiftEndDraft(userId, args);
      case 'expense_create':
        return simpleAction({
          tool: 'expense_create',
          title: ASSISTANT_CARD_LABELS.expenseCreated,
          description:
            'پس از تأیید شما، این هزینه در دفتر هزینه‌های شما ثبت می‌شود.',
          changes: [
            {
              label: 'دسته',
              to: this.expenseCategoryFa(asText(args.category)),
            },
            {
              label: 'مبلغ',
              to: `${this.fmt(asNumber(args.amount))} تومان`,
            },
            { label: 'تاریخ', to: asText(args.date) },
            ...(args.note != null
              ? [{ label: ASSISTANT_CARD_LABELS.notes, to: asText(args.note) }]
              : []),
          ],
          args,
        });
      case 'expense_update':
        return this.buildExpenseUpdateDraft(userId, args);
      case 'complaint_reply':
        return this.buildComplaintReplyDraft(userId, args);
      case 'rating_visibility':
        return this.buildRatingVisibilityDraft(userId, args);
      case 'employee_register_assign':
        return this.buildEmployeeAssignDraft(userId, args);
      case 'debt_settle':
        return this.buildDebtSettleDraft(userId, args);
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
  ): Promise<{
    /** Absent only for a suppressed help lookup (`noRelevantGuide`). */
    report?: AssistantReport;
    sourceIds: string[];
    documentHits?: { sourcePath: string; chunkId: string }[];
    noRelevantGuide?: boolean;
  }> {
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
      case 'list_menus':
        return this.buildListMenus(userId);
      case 'find_menu_items':
        return this.buildFindMenuItems(userId, args);
      case 'orders_overview':
        return this.buildOrdersOverview(userId, args);
      case 'order_lookup':
        return this.buildOrderLookup(userId, args);
      case 'tables_overview':
        return this.buildTablesOverview(userId, args);
      case 'reservations_overview':
        return this.buildReservationsOverview(userId, args);
      case 'purchase_overview':
        return this.buildPurchaseOverview(userId, args);
      case 'stock_proposal_suggest':
        return this.buildStockProposalSuggest(userId, args);
      case 'stock_proposal_list':
        return this.buildStockProposalList(userId, args);
      case 'reports_overview':
        return this.buildReportsOverview(userId, args);
      case 'expense_report':
        return this.buildExpenseReport(userId, args);
      case 'shift_report':
        return this.buildShiftReport(userId, args);
      case 'cash_register_report':
        return this.buildCashRegisterReport(userId, args);
      case 'ratings_insight':
        return this.buildRatingsInsight(userId, args);
      case 'complaint_insight':
        return this.buildComplaintInsight(userId, args);
      case 'debt_report':
        return this.buildDebtReport(userId, args);
      case 'employee_list':
        return this.buildEmployeeList(userId);
      case 'subscription_status':
        return this.buildSubscriptionStatus(userId);
      case 'daily_briefing':
        return this.buildDailyBriefing(userId);
      case 'app_help':
        return this.buildAppHelp(userId, args);
      case 'capability_lookup':
        return this.buildCapabilityLookup(args);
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
    // Snapshot handed to a clarification card so the owner's pick resumes
    // THIS call (سند §۵) instead of re-asking with an exact name.
    const pending = (arg: string, appendToItemIds = false) => ({
      tool,
      args: { ...args },
      arg,
      ...(appendToItemIds ? { appendToItemIds: true } : {}),
    });
    const itemName = asText(resolved.itemName).trim();
    if (itemName) {
      if (tool === 'recipe_lookup' || tool === 'recipe_upsert') {
        resolved.menuItemId = await this.resolveMenuItemId(
          userId,
          itemName,
          pending('menuItemId'),
        );
      } else if (tool === 'price_update') {
        const ids = Array.isArray(resolved.itemIds)
          ? [...(resolved.itemIds as unknown[])]
          : [];
        const id = await this.resolveMenuItemId(
          userId,
          itemName,
          pending('itemIds', true),
        );
        if (!ids.includes(id)) ids.push(id);
        resolved.itemIds = ids;
      } else if (tool === 'stock_in' || tool === 'stock_adjust') {
        resolved.itemId = await this.resolveInventoryItemId(
          userId,
          itemName,
          pending('itemId'),
        );
      } else if (tool === 'item_update' || tool === 'rating_visibility') {
        resolved.itemId = await this.resolveMenuItemId(
          userId,
          itemName,
          pending('itemId'),
        );
      }
      delete resolved.itemName;
    }
    const categoryName = asText(resolved.categoryName).trim();
    if (categoryName) {
      resolved.categoryId = await this.resolveCategoryId(
        userId,
        categoryName,
        pending('categoryId'),
      );
      delete resolved.categoryName;
    }
    const menuName = asText(resolved.menuName).trim();
    if (menuName) {
      resolved.menuId = await this.resolveMenuId(
        userId,
        menuName,
        pending('menuId'),
      );
      delete resolved.menuName;
    }
    const registerName = asText(resolved.registerName).trim();
    if (registerName) {
      resolved.registerId = await this.resolveRegisterId(
        userId,
        registerName,
        pending('registerId'),
      );
      delete resolved.registerName;
    }
    if (Array.isArray(resolved.registerNames)) {
      // Nested ambiguity has no single-arg resume; it fails as a 400 that
      // asks for the exact name instead of guessing a register.
      const ids = new Set<string>(
        Array.isArray(resolved.registerIds)
          ? (resolved.registerIds as string[])
          : [],
      );
      for (const name of resolved.registerNames as unknown[]) {
        ids.add(
          await this.resolveRegisterId(
            userId,
            asText(name).trim(),
            undefined,
            true,
          ),
        );
      }
      resolved.registerIds = [...ids];
      delete resolved.registerNames;
    }
    const tableLabel = asText(resolved.tableLabel).trim();
    if (tableLabel) {
      resolved.tableId = await this.resolveTableId(
        userId,
        tableLabel,
        pending('tableId'),
      );
      delete resolved.tableLabel;
    }
    const supplierName = asText(resolved.supplierName).trim();
    if (supplierName) {
      resolved.supplierId = await this.resolveSupplierId(
        userId,
        supplierName,
        pending('supplierId'),
      );
      delete resolved.supplierName;
    }
    const employeeName = asText(resolved.employeeName).trim();
    if (employeeName) {
      resolved.employeeId = await this.resolveEmployeeId(
        userId,
        employeeName,
        pending('employeeId'),
      );
      delete resolved.employeeName;
    }
    const orderNumber = asText(resolved.orderNumber).trim();
    if (orderNumber && !asText(resolved.orderId)) {
      resolved.orderId = await this.resolveOrderId(
        userId,
        orderNumber,
        pending('orderId'),
      );
      delete resolved.orderNumber;
    }
    const customerName = asText(resolved.customerName).trim();
    if (
      customerName &&
      tool === 'reservation_move' &&
      !asText(resolved.reservationId)
    ) {
      resolved.reservationId = await this.resolveReservationId(
        userId,
        customerName,
        pending('reservationId'),
      );
      delete resolved.customerName;
    }
    if (customerName && tool === 'debt_settle' && !asText(resolved.orderId)) {
      resolved.orderId = await this.resolveDebtOrderId(
        userId,
        customerName,
        pending('orderId'),
      );
      delete resolved.customerName;
    }
    const complaintType = asText(resolved.complaintType).trim();
    if (complaintType && !asText(resolved.complaintId)) {
      resolved.complaintId = await this.resolveComplaintId(
        userId,
        complaintType,
        pending('complaintId'),
      );
      delete resolved.complaintType;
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
  private oneTarget(
    matches: AssistantClarificationOption[],
    pending?: {
      tool: string;
      args: Record<string, unknown>;
      arg: string;
      appendToItemIds?: boolean;
    },
    strict = false,
  ): string {
    if (matches.length === 0) {
      throw new NotFoundException('assistant.target_not_found');
    }
    if (matches.length > 1) {
      // Nested selectors (strict) cannot resume on one arg; they answer with
      // the clarifying 400 instead of a resumable card.
      if (strict) {
        throw new BadRequestException('assistant.ambiguous_target');
      }
      throw new AssistantAmbiguousTargetError(matches, pending);
    }
    return matches[0].id;
  }

  /** This owner's menu trees, never another tenant's. */
  private async ownedTrees(userId: string): Promise<MenuResponse[]> {
    const { items: menus } = await this.menuRepository.findMenusByUserId(
      userId,
      { limit: 100000 },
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
    pending?: {
      tool: string;
      args: Record<string, unknown>;
      arg: string;
      appendToItemIds?: boolean;
    },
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
    return this.oneTarget(matches, pending);
  }

  private async resolveCategoryId(
    userId: string,
    name: string,
    pending?: {
      tool: string;
      args: Record<string, unknown>;
      arg: string;
      appendToItemIds?: boolean;
    },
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
    return this.oneTarget(matches, pending);
  }

  private async resolveMenuId(
    userId: string,
    name: string,
    pending?: {
      tool: string;
      args: Record<string, unknown>;
      arg: string;
      appendToItemIds?: boolean;
    },
  ): Promise<string> {
    const wanted = this.normalizeName(name);
    const trees = await this.ownedTrees(userId);
    return this.oneTarget(
      trees
        .filter((tree) => this.normalizeName(tree.name) === wanted)
        .map((tree) => ({ id: tree.id, label: tree.name })),
      pending,
    );
  }

  private async resolveInventoryItemId(
    userId: string,
    name: string,
    pending?: {
      tool: string;
      args: Record<string, unknown>;
      arg: string;
      appendToItemIds?: boolean;
    },
    strict = false,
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
    return this.oneTarget(matches, pending, strict);
  }

  /** A cash register by exact stored name (سند §۳ shift/register tools). */
  private async resolveRegisterId(
    userId: string,
    name: string,
    pending?: {
      tool: string;
      args: Record<string, unknown>;
      arg: string;
      appendToItemIds?: boolean;
    },
    strict = false,
  ): Promise<string> {
    if (!this.cashRegisterService) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }
    const wanted = this.normalizeName(name);
    const { items } = await this.cashRegisterService.list(userId);
    const matches = (items ?? [])
      .filter(
        (row) =>
          this.normalizeName(
            (row as unknown as Record<string, unknown>).name,
          ) === wanted,
      )
      .map((row) => ({
        id:
          asId((row as unknown as Record<string, unknown>)._id) ||
          asId((row as unknown as Record<string, unknown>).id),
        label: asText((row as unknown as Record<string, unknown>).name),
      }))
      .filter((row) => row.id !== '');
    return this.oneTarget(matches, pending, strict);
  }

  /** A dining table by its exact label. */
  private async resolveTableId(
    userId: string,
    label: string,
    pending?: {
      tool: string;
      args: Record<string, unknown>;
      arg: string;
      appendToItemIds?: boolean;
    },
  ): Promise<string> {
    if (!this.tableService) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }
    const wanted = this.normalizeName(label);
    const matches: AssistantClarificationOption[] = [];
    let page = 1;
    for (;;) {
      const { items, total } = await this.tableService.list(userId, {
        page,
        limit: 100,
      } as never);
      for (const row of items ?? []) {
        if (
          this.normalizeName(
            (row as unknown as Record<string, unknown>).label,
          ) === wanted
        ) {
          matches.push({
            id:
              asId((row as unknown as Record<string, unknown>)._id) ||
              asId((row as unknown as Record<string, unknown>).id),
            label: asText((row as unknown as Record<string, unknown>).label),
            hint: `${asText((row as unknown as Record<string, unknown>).capacity)} نفر`,
          });
        }
      }
      if (
        matches.length > 1 ||
        page * 100 >= (total ?? 0) ||
        (items ?? []).length === 0
      )
        break;
      page++;
    }
    return this.oneTarget(
      matches.filter((m) => m.id !== ''),
      pending,
    );
  }

  /** A supplier by exact stored name, paging the directory. */
  private async resolveSupplierId(
    userId: string,
    name: string,
    pending?: {
      tool: string;
      args: Record<string, unknown>;
      arg: string;
      appendToItemIds?: boolean;
    },
  ): Promise<string> {
    if (!this.supplierService) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }
    const wanted = this.normalizeName(name);
    const matches: AssistantClarificationOption[] = [];
    let page = 1;
    for (;;) {
      const { items, total } = await this.supplierService.list(userId, {
        page,
        limit: 100,
      } as never);
      for (const row of items ?? []) {
        if (
          this.normalizeName(
            (row as unknown as Record<string, unknown>).name,
          ) === wanted
        ) {
          matches.push({
            id:
              asId((row as unknown as Record<string, unknown>).id) ||
              asId((row as unknown as Record<string, unknown>)._id),
            label: asText((row as unknown as Record<string, unknown>).name),
          });
        }
      }
      if (
        matches.length > 1 ||
        page * 100 >= (total ?? 0) ||
        (items ?? []).length === 0
      )
        break;
      page++;
    }
    return this.oneTarget(
      matches.filter((m) => m.id !== ''),
      pending,
    );
  }

  /** An employee by exact display name (never by username). */
  private async resolveEmployeeId(
    userId: string,
    name: string,
    pending?: {
      tool: string;
      args: Record<string, unknown>;
      arg: string;
      appendToItemIds?: boolean;
    },
  ): Promise<string> {
    if (!this.employeeService) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }
    const wanted = this.normalizeName(name);
    const { items } = await this.employeeService.list(userId);
    const matches = (items ?? [])
      .filter(
        (row) =>
          this.normalizeName(
            (row as unknown as Record<string, unknown>).name,
          ) === wanted,
      )
      .map((row) => ({
        id:
          asId((row as unknown as Record<string, unknown>)._id) ||
          asId((row as unknown as Record<string, unknown>).id),
        label: asText((row as unknown as Record<string, unknown>).name),
        hint: asText((row as unknown as Record<string, unknown>).position),
      }))
      .filter((row) => row.id !== '');
    return this.oneTarget(matches, pending);
  }

  /** An order by its exact owner-facing number. */
  private async resolveOrderId(
    userId: string,
    orderNumber: string,
    pending?: {
      tool: string;
      args: Record<string, unknown>;
      arg: string;
      appendToItemIds?: boolean;
    },
  ): Promise<string> {
    const wanted = orderNumber.trim();
    const { items } = await this.orderService.listOrders(userId, {
      search: wanted,
      limit: 100,
    } as never);
    const matches = (items ?? [])
      .filter(
        (row) =>
          asText(
            (row as unknown as Record<string, unknown>).orderNumber,
          ).trim() === wanted,
      )
      .map((row) => ({
        id: asText((row as unknown as Record<string, unknown>).id),
        label: wanted,
        hint: asText((row as unknown as Record<string, unknown>).status),
      }))
      .filter((row) => row.id !== '');
    return this.oneTarget(matches, pending);
  }

  /** The owner's open debt for an exact customer display name. */
  private async resolveDebtOrderId(
    userId: string,
    customerName: string,
    pending?: {
      tool: string;
      args: Record<string, unknown>;
      arg: string;
      appendToItemIds?: boolean;
    },
  ): Promise<string> {
    const wanted = this.normalizeName(customerName);
    const { items } = await this.orderService.listDebts(userId, {
      search: customerName,
      status: 'open',
      limit: 100,
    } as never);
    const matches = (items ?? [])
      .filter(
        (row) =>
          this.normalizeName(
            (row as unknown as Record<string, unknown>).customerName,
          ) === wanted &&
          asNumber((row as unknown as Record<string, unknown>).balance) > 0,
      )
      .map((row) => ({
        id: asText((row as unknown as Record<string, unknown>).orderId),
        label: asText((row as unknown as Record<string, unknown>).customerName),
        hint: asText((row as unknown as Record<string, unknown>).orderNumber),
      }))
      .filter((row) => row.id !== '');
    return this.oneTarget(matches, pending);
  }

  /** A reservation by exact customer display name (upcoming first). */
  private async resolveReservationId(
    userId: string,
    customerName: string,
    pending?: {
      tool: string;
      args: Record<string, unknown>;
      arg: string;
      appendToItemIds?: boolean;
    },
  ): Promise<string> {
    if (!this.reservationService) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }
    const wanted = this.normalizeName(customerName);
    const { items } = await this.reservationService.list(userId, {
      limit: 100,
    } as never);
    const now = Date.now();
    const matches = (items ?? [])
      .filter((row) => {
        const record = row as unknown as Record<string, unknown>;
        const starts = epochOf(record.startsAt);
        return (
          this.normalizeName(record.customerName) === wanted &&
          (record.status === 'pending' || record.status === 'confirmed') &&
          (!Number.isFinite(starts) || starts >= now - 86_400_000)
        );
      })
      .map((row) => ({
        id:
          asId((row as unknown as Record<string, unknown>)._id) ||
          asId((row as unknown as Record<string, unknown>).id),
        label: asText((row as unknown as Record<string, unknown>).customerName),
        hint: asText((row as unknown as Record<string, unknown>).startsAt),
      }))
      .filter((row) => row.id !== '');
    return this.oneTarget(matches, pending);
  }

  /** The newest open complaint of a type, or a clarification when several. */
  private async resolveComplaintId(
    userId: string,
    type: string,
    pending?: {
      tool: string;
      args: Record<string, unknown>;
      arg: string;
      appendToItemIds?: boolean;
    },
  ): Promise<string> {
    if (!this.complaintService) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }
    for (const status of ['new', 'in_review'] as const) {
      const { items } = await this.complaintService.listComplaints(userId, {
        type,
        status,
        limit: 5,
      } as never);
      const rows = items ?? [];
      if (rows.length === 0) continue;
      const matches = rows.map((row) => ({
        id:
          asId((row as unknown as Record<string, unknown>)._id) ||
          asId((row as unknown as Record<string, unknown>).id),
        label: type,
        hint: asText((row as unknown as Record<string, unknown>).createdAt),
      }));
      return this.oneTarget(matches, pending);
    }
    throw new NotFoundException('assistant.target_not_found');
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

  // ------------------------------------------------- expansion read tools (§۳)
  // Every builder below reads through the owning module's public service
  // with the tenant id, strips contact/credential fields before the card is
  // built, and stamps the card with simpleReport. Zero, no-data, planRefused
  // (thrown, converted by the loop) and failed reads stay distinct (§۴).

  private fmt(value: number): string {
    return new Intl.NumberFormat('en-US').format(value);
  }

  private dayWindow(args: Record<string, unknown>, defaultDays: number) {
    const days = typeof args.days === 'number' ? args.days : defaultDays;
    const now = new Date();
    const window = this.readWindow(args, days, now);
    return { days, now, from: window.from, to: window.to };
  }

  private async buildListMenus(
    userId: string,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    const { items, total } = await this.menuService.getMenusByUserId(userId, {
      pageNumber: 1,
      pageSize: 100,
    } as never);
    const menus = items ?? [];
    if (menus.length === 0) {
      throw new NotFoundException('assistant.no_menus_yet');
    }
    return {
      report: simpleReport({
        title: ASSISTANT_CARD_LABELS.menusList,
        period: ASSISTANT_CARD_LABELS.today,
        metrics: [
          { label: ASSISTANT_CARD_LABELS.menusList, value: this.fmt(total) },
        ],
        rows: menus.slice(0, 20).map((menu) => ({
          label: asText(menu.name),
          value: `${themeLabelOf(menu.theme)} · ${asNumber(menu.itemsCount)} آیتم`,
          amount: asNumber(menu.itemsCount),
        })),
        ...(total > menus.slice(0, 20).length
          ? {
              truncated: true,
              totalRows: total,
              footer: `فقط ${Math.min(20, menus.length)} ردیف نمایش داده شد.`,
            }
          : {}),
      }),
      sourceIds: collectSourceIds(menus.slice(0, 20)),
    };
  }

  private async buildFindMenuItems(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    const trees = await this.ownedTrees(userId);
    const query = this.normalizeName(args.query);
    const menuId = asText(args.menuId);
    const categoryId = asText(args.categoryId);
    const limit =
      typeof args.limit === 'number' ? Math.min(args.limit, 50) : 20;
    const matched: {
      id: string;
      label: string;
      value: string;
      amount: number;
    }[] = [];
    for (const tree of trees) {
      if (menuId && tree.id !== menuId) continue;
      for (const category of tree.categories ?? []) {
        if (categoryId && category.id !== categoryId) continue;
        for (const item of category.items ?? []) {
          const names = [
            item.name,
            ...(item.translations ?? []).map((row) => row.name ?? ''),
          ];
          if (
            query &&
            !names.some((n) => this.normalizeName(n).includes(query))
          ) {
            continue;
          }
          matched.push({
            id: item.id,
            label: item.name,
            value: `${this.fmt(asNumber(item.price))} تومان · ${category.name} · ${item.available ? 'قابل سفارش' : 'پنهان'}`,
            amount: asNumber(item.price),
          });
        }
      }
    }
    const shown = matched.slice(0, limit);
    return {
      report: simpleReport({
        title: ASSISTANT_CARD_LABELS.menuItemsFound,
        period: ASSISTANT_CARD_LABELS.today,
        metrics: [
          {
            label: ASSISTANT_CARD_LABELS.menuItemsFound,
            value: this.fmt(matched.length),
          },
        ],
        rows: shareRowsOf(shown),
        ...(matched.length > shown.length
          ? {
              truncated: true,
              totalRows: matched.length,
              footer: `فقط ${shown.length} ردیف از ${matched.length} نمایش داده شد.`,
            }
          : matched.length === 0
            ? { footer: 'آیتمی با این جستجو پیدا نشد.' }
            : {}),
      }),
      sourceIds: shown.map((row) => row.id),
    };
  }

  private async buildOrdersOverview(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    const { from, to } = this.dayWindow(args, DEFAULT_SALES_DAYS);
    const status = asText(args.status).trim();
    const queryWindow = { from, to, limit: 20, page: 1 };
    const recent = status
      ? await this.orderService.listOrders(userId, {
          ...queryWindow,
          status,
        } as never)
      : await this.orderService.listOrders(userId, queryWindow as never);
    let openCount = 0;
    if (!status) {
      for (const open of ['pending', 'confirmed', 'preparing', 'ready']) {
        const part = await this.orderService.listOrders(userId, {
          status: open,
          limit: 1,
          page: 1,
        } as never);
        openCount += part.total ?? 0;
      }
    }
    const items = (recent.items ?? []) as unknown as Record<string, unknown>[];
    const now = Date.now();
    const rows = items.slice(0, 20).map((item) => {
      const created = epochOf(item.createdAt);
      const age = Number.isFinite(created)
        ? Math.max(0, Math.round((now - created) / 60_000))
        : 0;
      const terminal =
        item.status === 'completed' || item.status === 'cancelled';
      return {
        label: asText(item.orderNumber),
        value: `${asText(item.status)} · ${this.fmt(asNumber(item.total))} تومان${terminal ? '' : ` · ${age} دقیقه در انتظار`}`,
      };
    });
    return {
      report: simpleReport({
        title: ASSISTANT_CARD_LABELS.ordersOverview,
        period: `${from} تا ${to}`,
        metrics: [
          {
            label: ASSISTANT_CARD_LABELS.matchingOrders,
            value: this.fmt(recent.total ?? items.length),
          },
          ...(status
            ? []
            : [
                {
                  label: ASSISTANT_CARD_LABELS.openOrders,
                  value: this.fmt(openCount),
                },
              ]),
        ],
        rows,
        ...(items.length === 0
          ? { footer: ASSISTANT_CARD_LABELS.noRecords }
          : {}),
      }),
      sourceIds: collectSourceIds(items),
    };
  }

  private async buildOrderLookup(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    const orderId = asText(args.orderId);
    // getOrderDetail carries customerPhone/cancelToken-adjacent fields; only
    // the named safe fields below ever reach the card (سند §۷).
    const detail = (await this.orderService.getOrderDetail(
      userId,
      orderId,
    )) as Record<string, unknown>;
    const items = (detail.items ?? []) as unknown as Record<string, unknown>[];
    return {
      report: simpleReport({
        title: `${ASSISTANT_CARD_LABELS.orderCard} ${asText(detail.orderNumber)}`,
        period: ASSISTANT_CARD_LABELS.today,
        metrics: [
          {
            label: ASSISTANT_CARD_LABELS.statusLabel,
            value: asText(detail.status),
          },
          {
            label: ASSISTANT_CARD_LABELS.orderTotal,
            value: `${this.fmt(asNumber(detail.total))} تومان`,
          },
          ...(typeof detail.paidAmount === 'number'
            ? [
                {
                  label: ASSISTANT_CARD_LABELS.paidAmount,
                  value: `${this.fmt(asNumber(detail.paidAmount))} تومان`,
                },
              ]
            : []),
          ...(typeof detail.remaining === 'number'
            ? [
                {
                  label: ASSISTANT_CARD_LABELS.remainingAmount,
                  value: `${this.fmt(asNumber(detail.remaining))} تومان`,
                },
              ]
            : []),
        ],
        rows: shareRowsOf(
          items.map((item) => ({
            label: asText(item.name),
            value: `${asNumber(item.qty)} × ${this.fmt(asNumber(item.price))}`,
            amount: asNumber(item.qty) * asNumber(item.price),
          })),
        ),
        footer: asText(detail.customerName)
          ? `سفارش ${asText(detail.orderNumber)} برای ${asText(detail.customerName)}`
          : undefined,
      }),
      sourceIds: collectSourceIds({ orderId, items }),
    };
  }

  private async buildTablesOverview(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    if (!this.tableService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const activeOnly = args.activeOnly === true;
    const { items, total } = await this.tableService.list(userId, {
      ...(activeOnly ? { isActive: true } : {}),
      page: 1,
      limit: 100,
    } as never);
    const tables = (items ?? []) as unknown as Record<string, unknown>[];
    const active = tables.filter((t) => t.isActive !== false).length;
    const occupied = tables.filter((t) => t.occupied === true).length;
    const reserved = tables.filter((t) => t.reserved === true).length;
    return {
      report: simpleReport({
        title: ASSISTANT_CARD_LABELS.tablesCard,
        period: ASSISTANT_CARD_LABELS.today,
        metrics: [
          {
            label: ASSISTANT_CARD_LABELS.activeTables,
            value: this.fmt(active),
          },
          {
            label: ASSISTANT_CARD_LABELS.occupiedTables,
            value: this.fmt(occupied),
          },
          {
            label: ASSISTANT_CARD_LABELS.reservedTables,
            value: this.fmt(reserved),
          },
        ],
        rows: tables.slice(0, 20).map((table) => ({
          label: asText(table.label),
          value: `${asNumber(table.capacity)} نفر · ${table.isActive === false ? 'غیرفعال' : table.occupied === true ? 'اشغال' : table.reserved === true ? 'رزروشده' : 'خالی'}`,
        })),
        ...(total > tables.length
          ? {
              truncated: true,
              totalRows: total,
              footer: `فقط ${tables.length} ردیف از ${total} نمایش داده شد.`,
            }
          : tables.length === 0
            ? { footer: ASSISTANT_CARD_LABELS.noRecords }
            : {}),
      }),
      sourceIds: collectSourceIds(tables.slice(0, 20)),
    };
  }

  private async buildReservationsOverview(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    if (!this.reservationService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const startOfToday = startOfLocalDay(new Date());
    const fromMs = asText(args.from)
      ? epochOf(args.from)
      : startOfToday.getTime();
    const toMs = asText(args.to)
      ? epochOf(args.to)
      : addLocalDays(startOfToday, 7).getTime() + 86_399_999;
    const status = asText(args.status).trim();
    const { items, total } = await this.reservationService.list(userId, {
      ...(status ? { status } : {}),
      page: 1,
      limit: 100,
    } as never);
    const all = (items ?? []) as unknown as Record<string, unknown>[];
    const inWindow = all
      .filter((row) => {
        const starts = epochOf(row.startsAt);
        return (
          Number.isFinite(starts) &&
          starts >= (fromMs || 0) &&
          starts <= (toMs || 0)
        );
      })
      .sort((a, b) => epochOf(a.startsAt) - epochOf(b.startsAt));
    // Detectable conflicts only: same table, overlapping intervals (§۳).
    let overlaps = 0;
    const byTable = new Map<string, Record<string, unknown>[]>();
    for (const row of inWindow) {
      const key = asText(row.tableId);
      byTable.set(key, [...(byTable.get(key) ?? []), row]);
    }
    for (const rows of byTable.values()) {
      for (let i = 0; i < rows.length; i++) {
        for (let j = i + 1; j < rows.length; j++) {
          const aStarts = epochOf(rows[i].startsAt);
          const aEnds = epochOf(rows[i].endsAt);
          const bStarts = epochOf(rows[j].startsAt);
          const bEnds = epochOf(rows[j].endsAt);
          if (
            Number.isFinite(aStarts) &&
            Number.isFinite(aEnds) &&
            Number.isFinite(bStarts) &&
            Number.isFinite(bEnds) &&
            aStarts < bEnds &&
            bStarts < aEnds
          ) {
            overlaps++;
          }
        }
      }
    }
    const tableLabels = new Map<string, string>();
    if (this.tableService && inWindow.length) {
      try {
        const tables = await this.tableService.list(userId, {
          page: 1,
          limit: 100,
        } as never);
        for (const table of (tables.items ?? []) as unknown as Record<
          string,
          unknown
        >[]) {
          tableLabels.set(
            asId(table._id) || asId(table.id),
            asText(table.label),
          );
        }
      } catch {
        // Labels are decoration; the reservation facts stand without them.
      }
    }
    const fmtTime = (value: unknown): string => {
      const at = epochOf(value);
      if (!Number.isFinite(at)) return asText(value);
      const date = new Date(at);
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${localDayKey(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    };
    return {
      report: simpleReport({
        title: ASSISTANT_CARD_LABELS.reservationsCard,
        period:
          Number.isFinite(fromMs) && Number.isFinite(toMs)
            ? `${localDayKey(new Date(fromMs))} تا ${localDayKey(new Date(toMs))}`
            : ASSISTANT_CARD_LABELS.today,
        metrics: [
          {
            label: ASSISTANT_CARD_LABELS.upcomingReservations,
            value: this.fmt(inWindow.length),
          },
          { label: ASSISTANT_CARD_LABELS.overlaps, value: this.fmt(overlaps) },
        ],
        rows: inWindow.slice(0, 20).map((row) => ({
          label: asText(row.customerName),
          value: `میز ${tableLabels.get(asText(row.tableId)) ?? '؟'} · ${asNumber(row.partySize)} نفر · ${fmtTime(row.startsAt)} · ${asText(row.status)}`,
        })),
        footer:
          total > all.length
            ? `فقط ${all.length} رزرو خوانده شد؛ بازهٔ کامل ممکن است رزرو بیشتری داشته باشد.`
            : inWindow.length === 0
              ? ASSISTANT_CARD_LABELS.noRecords
              : undefined,
        truncated: total > all.length,
        totalRows: total,
      }),
      sourceIds: collectSourceIds(inWindow.slice(0, 20)),
    };
  }

  private async buildPurchaseOverview(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    if (!this.purchaseOrderService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const status = asText(args.status).trim();
    const { items, total } = await this.purchaseOrderService.list(userId, {
      ...(status ? { status } : {}),
      page: 1,
      limit: 100,
    } as never);
    const orders = (items ?? []) as unknown as Record<string, unknown>[];
    let openCount = 0;
    if (!status) {
      for (const open of ['draft', 'approved', 'partially_received']) {
        const part = await this.purchaseOrderService.list(userId, {
          status: open,
          limit: 1,
          page: 1,
        } as never);
        openCount += part.total ?? 0;
      }
    }
    const shownTotal = orders.reduce(
      (sum, row) => sum + asNumber(row.totalAmount),
      0,
    );
    return {
      report: simpleReport({
        title: ASSISTANT_CARD_LABELS.purchasesCard,
        period: ASSISTANT_CARD_LABELS.today,
        metrics: [
          {
            label: ASSISTANT_CARD_LABELS.purchaseTotal,
            value: `${this.fmt(shownTotal)} تومان`,
          },
          ...(status
            ? [
                {
                  label: ASSISTANT_CARD_LABELS.matchingOrders,
                  value: this.fmt(total),
                },
              ]
            : [
                {
                  label: ASSISTANT_CARD_LABELS.openPurchases,
                  value: this.fmt(openCount),
                },
              ]),
        ],
        rows: shareRowsOf(
          orders.slice(0, 20).map((row) => ({
            label: asText(row.supplierName),
            value: `${asText(row.status)} · ${this.fmt(asNumber(row.totalAmount))} تومان`,
            amount: asNumber(row.totalAmount),
          })),
        ),
        footer:
          total > orders.length
            ? `جمع بالا فقط ${orders.length} سفارش نمایش‌داده‌شده از ${total} سفارش است.`
            : orders.length === 0
              ? ASSISTANT_CARD_LABELS.noRecords
              : undefined,
        truncated: total > orders.length,
        totalRows: total,
      }),
      sourceIds: collectSourceIds(orders.slice(0, 20)),
    };
  }

  private async buildStockProposalSuggest(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    const search = asText(args.search).trim();
    const { rows } = await this.readWholePantry(
      userId,
      { search, lowStock: true },
      20,
    );
    const suggestions = rows
      .map((row) => {
        const current = asNumber(row.currentStock);
        const min = asNumber(row.minStock);
        // The assumption is printed on the card, not hidden in the number:
        // restore to twice the reorder point. No consumption history is read
        // here, so this never claims a trend-based quantity (§۴).
        const suggested = min > 0 ? Math.max(0, min * 2 - current) : 0;
        return { row, current, min, suggested };
      })
      .filter((entry) => entry.min > 0);
    return {
      report: simpleReport({
        title: ASSISTANT_CARD_LABELS.stockSuggestion,
        period: ASSISTANT_CARD_LABELS.today,
        metrics: [
          {
            label: ASSISTANT_CARD_LABELS.runningOut,
            value: this.fmt(rows.length),
          },
        ],
        rows: suggestions.map((entry) => ({
          label: asText(entry.row.name),
          value: `موجودی ${entry.current} ${asText(entry.row.baseUnit)} · پیشنهاد ${entry.suggested} ${asText(entry.row.baseUnit)}`,
        })),
        footer:
          'مقدار پیشنهادی برآورد است (رساندن موجودی به دو برابر حداقل موجودی)؛ موجودی واقعی همان عدد چاپ‌شده است و خرید فقط با پیش‌نویس و تأیید شما ثبت می‌شود.',
      }),
      sourceIds: collectSourceIds(rows),
    };
  }

  private async buildStockProposalList(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    const status = asText(args.status).trim();
    const result = await this.inventoryService.listProposals(userId, {
      ...(status ? { status } : {}),
      page: 1,
      limit: 50,
    } as never);
    const proposals = (result.proposals ?? []) as unknown as Record<
      string,
      unknown
    >[];
    const pending = status
      ? proposals.filter((row) => row.status === 'pending').length
      : proposals.filter((row) => row.status === 'pending').length;
    return {
      report: simpleReport({
        title: ASSISTANT_CARD_LABELS.proposalsCard,
        period: ASSISTANT_CARD_LABELS.today,
        metrics: [
          {
            label: ASSISTANT_CARD_LABELS.pendingProposals,
            value: this.fmt(pending),
          },
          {
            label: ASSISTANT_CARD_LABELS.proposalsCard,
            value: this.fmt(result.total ?? proposals.length),
          },
        ],
        rows: proposals.slice(0, 20).map((row) => ({
          label: asText(row.itemNameSnapshot) || asText(row.itemName),
          value: `${asText(row.kind)} · ${asNumber(row.qty)} ${asText(row.unit)} · ${asText(row.status)}`,
        })),
        ...(proposals.length === 0
          ? { footer: ASSISTANT_CARD_LABELS.noRecords }
          : {}),
      }),
      sourceIds: collectSourceIds(proposals.slice(0, 20)),
    };
  }

  private async buildReportsOverview(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    const { from, to } = this.dayWindow(args, DEFAULT_SALES_DAYS);
    const requested = Array.isArray(args.sections)
      ? (args.sections as unknown[]).map((s) => asText(s))
      : [];
    const wanted = (name: string) =>
      requested.length === 0 || requested.includes(name);
    const metrics: AssistantReportMetric[] = [];
    const rows: { label: string; value: string; share: number }[] = [];
    const notes: string[] = [];
    const sourceIds: string[] = [];

    if (wanted('sales')) {
      try {
        const days =
          typeof args.days === 'number' ? args.days : DEFAULT_SALES_DAYS;
        const now = new Date();
        const overview = await this.reportsService.getOverview(userId, {
          from,
          to,
          include: ['sales', 'breakdowns'],
        });
        const sales = buildSalesReport(
          salesReportInputFromOverview(
            overview,
            overview.range.trendDays,
            now,
            days,
          ),
        );
        for (const metric of sales.metrics) metrics.push(metric);
        for (const row of sales.rows ?? []) rows.push(row);
        if (sales.truncated) {
          notes.push(`بخش فروش فقط ${overview.range.trendDays} روز خوانده شد.`);
        }
      } catch (error) {
        if (!(error instanceof PlanLimitExceededException)) throw error;
        notes.push(`فروش: ${ASSISTANT_CARD_LABELS.sectionUnavailable}`);
      }
    }
    if (wanted('expenses')) {
      try {
        const expenses = await this.readExpenseTotals(userId, {
          from,
          to,
        });
        metrics.push({
          label: ASSISTANT_CARD_LABELS.expensesTotal,
          value: `${this.fmt(expenses.total)} تومان`,
        });
        if (expenses.truncated) {
          notes.push(
            `جمع هزینه‌ها از ${expenses.count} ردیف نمایش‌داده‌شده محاسبه شده و ممکن است ناقص باشد.`,
          );
        }
      } catch (error) {
        if (!(error instanceof PlanLimitExceededException)) throw error;
        notes.push(`هزینه: ${ASSISTANT_CARD_LABELS.sectionUnavailable}`);
      }
    }
    if (wanted('profitLoss')) {
      try {
        const pl = await this.reportsService.getProfitLoss(userId, {
          from,
          to,
        });
        metrics.push(
          {
            label: ASSISTANT_CARD_LABELS.netProfit,
            value: `${this.fmt(pl.netProfit)} تومان`,
          },
          {
            label: ASSISTANT_CARD_LABELS.grossProfit,
            value: `${this.fmt(pl.grossProfit)} تومان`,
          },
          {
            label: ASSISTANT_CARD_LABELS.revenueNet,
            value: `${this.fmt(pl.revenue - pl.refunds)} تومان`,
          },
          {
            label: ASSISTANT_CARD_LABELS.cogs,
            value: `${this.fmt(pl.cogs)} تومان`,
          },
        );
      } catch (error) {
        if (!(error instanceof PlanLimitExceededException)) throw error;
        notes.push(`سود و زیان: ${ASSISTANT_CARD_LABELS.sectionUnavailable}`);
      }
    }
    return {
      report: simpleReport({
        title: ASSISTANT_CARD_LABELS.reportsCard,
        period: `${from} تا ${to}`,
        metrics,
        rows,
        footer: notes.length ? notes.join(' ') : undefined,
      }),
      sourceIds,
    };
  }

  /** Expense rows walked to their end (bounded); the sum is the ledger's. */
  private async readExpenseTotals(
    userId: string,
    filters: { from?: string; to?: string; category?: string },
  ): Promise<{
    total: number;
    count: number;
    byCategory: Map<string, number>;
    truncated: boolean;
  }> {
    if (!this.expenseService) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }
    const byCategory = new Map<string, number>();
    let total = 0;
    let count = 0;
    let page = 1;
    let truncated = false;
    for (;;) {
      const { items, total: all } = await this.expenseService.list(userId, {
        ...(filters.from ? { from: filters.from } : {}),
        ...(filters.to ? { to: filters.to } : {}),
        ...(filters.category ? { category: filters.category } : {}),
        page,
        limit: 100,
      } as never);
      const rows = (items ?? []) as unknown as Record<string, unknown>[];
      for (const row of rows) {
        const amount = asNumber(row.amount);
        total += amount;
        count++;
        const category = asText(row.category) || 'other';
        byCategory.set(category, (byCategory.get(category) ?? 0) + amount);
      }
      if (rows.length === 0 || count >= (all ?? count)) break;
      if (page >= 10) {
        truncated = true;
        break;
      }
      page++;
    }
    return { total, count, byCategory, truncated };
  }

  private async buildExpenseReport(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    const { from, to } = this.dayWindow(args, 30);
    const category = asText(args.category).trim();
    const totals = await this.readExpenseTotals(userId, {
      from,
      to,
      ...(category ? { category } : {}),
    });
    return {
      report: simpleReport({
        title: ASSISTANT_CARD_LABELS.expensesCard,
        period: `${from} تا ${to}`,
        metrics: [
          {
            label: ASSISTANT_CARD_LABELS.expensesTotal,
            value: `${this.fmt(totals.total)} تومان`,
          },
          { label: 'تعداد هزینهٔ ثبت‌شده', value: this.fmt(totals.count) },
        ],
        rows: shareRowsOf(
          [...totals.byCategory.entries()].map(([label, amount]) => ({
            label,
            value: `${this.fmt(amount)} تومان`,
            amount,
          })),
        ),
        footer: totals.truncated
          ? 'جمع از ردیف‌های خوانده‌شده محاسبه شده و ممکن است کل بازه نباشد.'
          : totals.count === 0
            ? ASSISTANT_CARD_LABELS.noRecords
            : undefined,
        truncated: totals.truncated,
      }),
      sourceIds: [],
    };
  }

  private async buildShiftReport(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    if (!this.shiftService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const { from, to } = this.dayWindow(args, DEFAULT_SALES_DAYS);
    const registerId = asText(args.cashRegisterId).trim();
    const result = await this.shiftService.report(userId, {
      from: `${from}T00:00:00.000`,
      to: `${to}T23:59:59.999`,
      ...(registerId ? { cashRegisterId: registerId } : {}),
    });
    const totals = (result.totals ?? {}) as Record<string, unknown>;
    const items = (result.items ?? []) as unknown as Record<string, unknown>[];
    let openLine: string | undefined;
    if (!registerId) {
      try {
        const open = await this.shiftService.getOpenOwnerShift(userId);
        const shift = open.shift as Record<string, unknown> | null;
        if (shift) {
          openLine = `شیفت مالک باز است؛ نقد مورد انتظار زنده ${this.fmt(asNumber(shift.expectedCash))} تومان و مغایرت فعلی ${this.fmt(asNumber(shift.discrepancy))} تومان است.`;
        }
      } catch {
        openLine = `شیفت باز: ${ASSISTANT_CARD_LABELS.sectionFailed}`;
      }
    }
    return {
      report: simpleReport({
        title: ASSISTANT_CARD_LABELS.shiftsCard,
        period: `${from} تا ${to}`,
        metrics: [
          {
            label: ASSISTANT_CARD_LABELS.sessions,
            value: this.fmt(asNumber(totals.sessions)),
          },
          {
            label: ASSISTANT_CARD_LABELS.expectedCash,
            value: `${this.fmt(asNumber(totals.expectedCash))} تومان`,
          },
          {
            label: ASSISTANT_CARD_LABELS.discrepancy,
            value: `${this.fmt(asNumber(totals.discrepancy))} تومان`,
          },
          {
            label: ASSISTANT_CARD_LABELS.cashSales,
            value: `${this.fmt(asNumber(totals.cashSalesTotal))} تومان`,
          },
        ],
        rows: items.slice(0, 10).map((row) => ({
          label: asText(row.clockInAt) || asText(row._id),
          value: `${asText(row.status)} · مغایرت ${this.fmt(asNumber(row.discrepancy))} تومان`,
        })),
        footer:
          [
            result.truncated
              ? 'فهرست شیفت‌ها کامل خوانده نشد؛ جمع‌های بالا از تجمیع کامل‌اند.'
              : undefined,
            openLine,
          ]
            .filter(Boolean)
            .join(' ') || undefined,
        truncated: result.truncated === true,
      }),
      sourceIds: collectSourceIds(items.slice(0, 10)),
    };
  }

  private async buildCashRegisterReport(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    if (!this.cashRegisterService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const { from, to } = this.dayWindow(args, DEFAULT_SALES_DAYS);
    const registerId = asText(args.cashRegisterId);
    const result = (await this.cashRegisterService.report(userId, registerId, {
      from: `${from}T00:00:00.000`,
      to: `${to}T23:59:59.999`,
    })) as unknown as Record<string, unknown>;
    const orders = (result.orders ?? {}) as Record<string, unknown>;
    const byMethod = (orders.byMethod ?? {}) as Record<
      string,
      Record<string, unknown>
    >;
    const shifts = (result.shifts ?? {}) as Record<string, unknown>;
    const register = (result.cashRegister ?? {}) as Record<string, unknown>;
    return {
      report: simpleReport({
        title: `${ASSISTANT_CARD_LABELS.registerCard} ${asText(register.name)}`,
        period: `${from} تا ${to}`,
        metrics: [
          {
            label: ASSISTANT_CARD_LABELS.registerOrders,
            value: this.fmt(asNumber(orders.count)),
          },
          {
            label: ASSISTANT_CARD_LABELS.orderTotal,
            value: `${this.fmt(asNumber(orders.total))} تومان`,
          },
          {
            label: ASSISTANT_CARD_LABELS.cashByMethod,
            value: `${this.fmt(asNumber(byMethod.cash?.total))} تومان`,
          },
          {
            label: ASSISTANT_CARD_LABELS.cardByMethod,
            value: `${this.fmt(asNumber(byMethod.card?.total))} تومان`,
          },
          {
            label: ASSISTANT_CARD_LABELS.creditByMethod,
            value: `${this.fmt(asNumber(byMethod.credit?.total))} تومان`,
          },
          {
            label: ASSISTANT_CARD_LABELS.discrepancy,
            value: `${this.fmt(asNumber(shifts.discrepancy))} تومان`,
          },
        ],
      }),
      sourceIds: [registerId],
    };
  }

  private async buildRatingsInsight(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    const { from, to } = this.dayWindow(args, 30);
    const overview = await this.reportsService.getOverview(userId, {
      from,
      to,
      include: ['ratingsSummary'],
    });
    const summary = overview.ratingsSummary;
    const average = summary?.average;
    return {
      report: simpleReport({
        title: ASSISTANT_CARD_LABELS.ratingsCard,
        period: `${from} تا ${to}`,
        metrics: [
          {
            label: ASSISTANT_CARD_LABELS.averageRating,
            value:
              average === null || average === undefined ? '—' : String(average),
          },
          {
            label: ASSISTANT_CARD_LABELS.ratingCount,
            value: this.fmt(summary?.count ?? 0),
          },
        ],
        rows: shareRowsOf(
          (summary?.distribution ?? []).map((row) => ({
            label: `${row.stars} ستاره`,
            value: this.fmt(row.count),
            amount: row.count,
          })),
        ),
        footer:
          !summary || summary.count === 0
            ? ASSISTANT_CARD_LABELS.noRecords
            : undefined,
      }),
      sourceIds: [],
    };
  }

  private async buildComplaintInsight(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    if (!this.complaintService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const { from, to } = this.dayWindow(args, 30);
    const fromMs = epochOf(from);
    const toMs = epochOf(to) + 86_399_999;
    const status = asText(args.status).trim();
    const type = asText(args.type).trim();
    const byStatus = new Map<string, number>();
    const byType = new Map<string, number>();
    let total = 0;
    let page = 1;
    let truncated = false;
    const seenIds: string[] = [];
    for (;;) {
      const { items, total: all } = await this.complaintService.listComplaints(
        userId,
        {
          ...(status ? { status } : {}),
          ...(type ? { type } : {}),
          page,
          limit: 100,
        } as never,
      );
      const rows = (items ?? []) as unknown as Record<string, unknown>[];
      for (const row of rows) {
        const created = epochOf(row.createdAt);
        if (
          Number.isFinite(fromMs) &&
          Number.isFinite(toMs) &&
          Number.isFinite(created) &&
          (created < fromMs || created > toMs)
        ) {
          continue;
        }
        total++;
        byStatus.set(
          asText(row.status),
          (byStatus.get(asText(row.status)) ?? 0) + 1,
        );
        byType.set(asText(row.type), (byType.get(asText(row.type)) ?? 0) + 1);
        if (seenIds.length < 20) seenIds.push(asId(row._id) || asId(row.id));
      }
      if (rows.length === 0 || page * 100 >= (all ?? 0)) break;
      if (page >= 5) {
        truncated = true;
        break;
      }
      page++;
    }
    return {
      report: simpleReport({
        title: ASSISTANT_CARD_LABELS.complaintsCard,
        period: `${from} تا ${to}`,
        metrics: [
          {
            label: ASSISTANT_CARD_LABELS.complaintsCard,
            value: this.fmt(total),
          },
          {
            label: ASSISTANT_CARD_LABELS.unansweredComplaints,
            value: this.fmt(byStatus.get('new') ?? 0),
          },
          {
            label: ASSISTANT_CARD_LABELS.statusLabel,
            value:
              [...byStatus.entries()]
                .map(([key, count]) => `${key}: ${count}`)
                .join('، ') || '—',
          },
        ],
        rows: shareRowsOf(
          [...byType.entries()].map(([label, amount]) => ({
            label,
            value: this.fmt(amount),
            amount,
          })),
        ),
        footer: truncated
          ? 'همهٔ شکایت‌های بازه خوانده نشدند؛ شمارش نمایش‌داده‌شده ممکن است ناقص باشد.'
          : total === 0
            ? ASSISTANT_CARD_LABELS.noRecords
            : undefined,
        truncated,
      }),
      sourceIds: seenIds.filter(Boolean),
    };
  }

  private async buildDebtReport(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    const search = asText(args.search).trim();
    const minBalance =
      typeof args.minBalance === 'number' ? args.minBalance : 0;
    const limit =
      typeof args.limit === 'number' ? Math.min(args.limit, 50) : 20;
    let balanceTotal = 0;
    let debtors = 0;
    const matched: {
      label: string;
      value: string;
      amount: number;
      id: string;
    }[] = [];
    let page = 1;
    let truncated = false;
    for (;;) {
      const result = (await this.orderService.listDebts(userId, {
        ...(search ? { search } : {}),
        status: 'open',
        page,
        limit: 100,
      } as never)) as unknown as Record<string, unknown>;
      const items = (result.items ?? []) as unknown as Record<
        string,
        unknown
      >[];
      for (const item of items) {
        const balance = asNumber(item.balance);
        if (balance <= 0) continue;
        balanceTotal += balance;
        debtors++;
        if (balance >= minBalance) {
          matched.push({
            label: asText(item.customerName),
            value: `${this.fmt(balance)} تومان · سفارش ${asText(item.orderNumber)}`,
            amount: balance,
            id: asText(item.orderId),
          });
        }
      }
      const all =
        typeof result.total === 'number' ? result.total : items.length;
      if (items.length === 0 || page * 100 >= all) break;
      if (page >= 10) {
        truncated = true;
        break;
      }
      page++;
    }
    matched.sort((a, b) => b.amount - a.amount);
    const serviceTotals = (await this.orderService.listDebts(userId, {
      ...(search ? { search } : {}),
      status: 'open',
      limit: 1,
    } as never)) as unknown as Record<string, unknown>;
    const totals = serviceTotals.totals as Record<string, unknown> | undefined;
    if (totals && typeof totals.balance === 'number' && !truncated) {
      balanceTotal = totals.balance;
    }
    return {
      report: simpleReport({
        title: ASSISTANT_CARD_LABELS.debtsCard,
        period: ASSISTANT_CARD_LABELS.today,
        metrics: [
          {
            label: ASSISTANT_CARD_LABELS.totalBalance,
            value: `${this.fmt(balanceTotal)} تومان`,
          },
          { label: ASSISTANT_CARD_LABELS.debtors, value: this.fmt(debtors) },
        ],
        rows: shareRowsOf(matched.slice(0, limit)),
        footer: truncated
          ? 'جمع بدهی از ردیف‌های خوانده‌شده محاسبه شده و ممکن است کل بدهی نباشد.'
          : debtors === 0
            ? 'بدهی بازی ثبت نشده است.'
            : undefined,
        truncated,
        totalRows: truncated ? debtors : undefined,
      }),
      sourceIds: matched.slice(0, limit).map((row) => row.id),
    };
  }

  private async buildEmployeeList(
    userId: string,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    if (!this.employeeService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const { items } = await this.employeeService.list(userId);
    const employees = (items ?? []) as unknown as Record<string, unknown>[];
    // Register names for the assignment column; ids alone say nothing (§۳).
    const registerNames = new Map<string, string>();
    if (this.cashRegisterService) {
      try {
        const registers = await this.cashRegisterService.list(userId);
        for (const row of (registers.items ?? []) as unknown as Record<
          string,
          unknown
        >[]) {
          registerNames.set(asId(row._id) || asId(row.id), asText(row.name));
        }
      } catch {
        // The employee facts stand without register labels.
      }
    }
    const active = employees.filter((row) => row.isActive !== false).length;
    return {
      report: simpleReport({
        title: ASSISTANT_CARD_LABELS.employeesCard,
        period: ASSISTANT_CARD_LABELS.today,
        metrics: [
          {
            label: ASSISTANT_CARD_LABELS.activeEmployees,
            value: this.fmt(active),
          },
          {
            label: ASSISTANT_CARD_LABELS.allEmployees,
            value: this.fmt(employees.length),
          },
        ],
        rows: employees.slice(0, 20).map((row) => {
          const links = Array.isArray(row.cashRegisters)
            ? (row.cashRegisters as unknown[])
            : [];
          const names = links
            .map((link) =>
              typeof link === 'string'
                ? (registerNames.get(link) ?? link)
                : (registerNames.get(
                    asId((link as Record<string, unknown>)?.cashRegisterId) ||
                      asId((link as Record<string, unknown>)?.id),
                  ) ?? ''),
            )
            .filter(Boolean)
            .slice(0, 3)
            .join('، ');
          return {
            label: asText(row.name),
            value: `${asText(row.position) || '—'} · ${row.isActive === false ? 'غیرفعال' : 'فعال'} · صندوق: ${names || '—'}`,
          };
        }),
        ...(employees.length === 0
          ? { footer: ASSISTANT_CARD_LABELS.noRecords }
          : {}),
      }),
      sourceIds: collectSourceIds(employees.slice(0, 20)),
    };
  }

  private async buildSubscriptionStatus(
    userId: string,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    if (!this.subscriptionService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const snapshot = await this.subscriptionService.getSnapshot(userId);
    const limits = snapshot.plan.limits as unknown as Record<string, unknown>;
    const usage = snapshot.usage as unknown as Record<string, unknown>;
    const sub = (snapshot.subscription ?? null) as Record<
      string,
      unknown
    > | null;
    const monthly = limits.aiRequestsPerMonth;
    const used = asNumber(usage.aiRequestsThisMonth);
    const aiLeft =
      limits.ai === false
        ? 'در پلن فعال نیست'
        : monthly === null || monthly === undefined
          ? 'نامحدود'
          : this.fmt(Math.max(0, asNumber(monthly) - used));
    const features: string[] = [];
    const featureFa: Record<string, string> = {
      orders: 'سفارش',
      inventory: 'انبار',
      receipts: 'رسید خرید',
      ai: 'دستیار',
      loyalty: 'وفاداری',
    };
    for (const [key, label] of Object.entries(featureFa)) {
      if (limits[key] === true) features.push(label);
    }
    const endDate = sub ? asText(sub.endDate) : '';
    return {
      report: simpleReport({
        title: ASSISTANT_CARD_LABELS.subscriptionCard,
        period: ASSISTANT_CARD_LABELS.today,
        metrics: [
          {
            label: ASSISTANT_CARD_LABELS.currentPlan,
            value: snapshot.plan.name,
          },
          {
            label: ASSISTANT_CARD_LABELS.planEnd,
            value: endDate ? endDate.slice(0, 10) : 'بدون تاریخ پایان',
          },
          {
            label: ASSISTANT_CARD_LABELS.daysRemaining,
            value:
              sub && typeof sub.daysRemaining === 'number'
                ? this.fmt(sub.daysRemaining)
                : '—',
          },
          {
            label: ASSISTANT_CARD_LABELS.aiUsage,
            value: this.fmt(used),
          },
          { label: ASSISTANT_CARD_LABELS.aiQuotaLeft, value: aiLeft },
        ],
        footer: features.length
          ? `قابلیت‌های فعال در پلن شما: ${features.join('، ')}.`
          : 'هیچ قابلیت اضافه‌ای در پلن شما فعال نیست.',
      }),
      sourceIds: [],
    };
  }

  private async buildDailyBriefing(
    userId: string,
  ): Promise<{ report: AssistantReport; sourceIds: string[] }> {
    const metrics: AssistantReportMetric[] = [];
    const rows: { label: string; value: string }[] = [];
    const notes: string[] = [];
    const run = async (
      section: string,
      load: () => Promise<void>,
    ): Promise<void> => {
      try {
        await load();
      } catch (error) {
        if (error instanceof PlanLimitExceededException) {
          notes.push(`${section}: ${ASSISTANT_CARD_LABELS.sectionUnavailable}`);
        } else {
          const raw =
            (error as { code?: unknown })?.code ?? (error as Error)?.name;
          this.logger.warn(
            `Briefing section failed (${section}): ${typeof raw === 'string' ? raw.slice(0, 32) : 'unknown'}`,
          );
          notes.push(`${section}: ${ASSISTANT_CARD_LABELS.sectionFailed}`);
        }
      }
    };

    await run('سفارش‌های باز', async () => {
      let open = 0;
      let oldest: Record<string, unknown> | null = null;
      let oldestAt = Number.POSITIVE_INFINITY;
      for (const status of ['pending', 'confirmed', 'preparing', 'ready']) {
        const part = await this.orderService.listOrders(userId, {
          status,
          limit: 5,
          page: 1,
        } as never);
        open += part.total ?? 0;
        for (const item of (part.items ?? []) as unknown as Record<
          string,
          unknown
        >[]) {
          const created = epochOf(item.createdAt);
          if (Number.isFinite(created) && created < oldestAt) {
            oldestAt = created;
            oldest = item;
          }
        }
      }
      metrics.push({
        label: ASSISTANT_CARD_LABELS.openOrders,
        value: this.fmt(open),
      });
      if (oldest) {
        const age = Math.max(0, Math.round((Date.now() - oldestAt) / 60_000));
        rows.push({
          label: `سفارش ${asText(oldest.orderNumber)}`,
          value: `${asText(oldest.status)} · ${age} دقیقه در انتظار`,
        });
      }
    });

    await run('انبار', async () => {
      const overview = await this.reportsService.getOverview(userId, {
        include: ['inventory'],
      });
      const low = overview.inventory?.lowStock ?? [];
      metrics.push({
        label: ASSISTANT_CARD_LABELS.runningOut,
        value: this.fmt(overview.inventory?.lowStockCount ?? low.length),
      });
      for (const item of low.slice(0, 3)) {
        rows.push({
          label: item.name,
          value: `موجودی ${item.currentStock} ${item.baseUnit}`,
        });
      }
      if ((overview.inventory?.expiringCount ?? 0) > 0) {
        rows.push({
          label: ASSISTANT_CARD_LABELS.expiryDate,
          value: `${overview.inventory?.expiringCount} مورد تا ۳۰ روز آینده`,
        });
      }
    });

    await run('صندوق و شیفت', async () => {
      if (!this.shiftService) {
        notes.push(`صندوق و شیفت: ${ASSISTANT_CARD_LABELS.sectionUnavailable}`);
        return;
      }
      const open = await this.shiftService.getOpenOwnerShift(userId);
      const shift = open.shift as Record<string, unknown> | null;
      if (!shift) {
        rows.push({ label: 'شیفت مالک', value: 'شیفت بازی نیست' });
        return;
      }
      const discrepancy = asNumber(shift.discrepancy);
      rows.push({
        label: 'شیفت مالک باز',
        value: `نقد مورد انتظار ${this.fmt(asNumber(shift.expectedCash))} تومان · مغایرت ${this.fmt(discrepancy)} تومان`,
      });
      if (discrepancy !== 0) {
        metrics.push({
          label: ASSISTANT_CARD_LABELS.discrepancy,
          value: `${this.fmt(discrepancy)} تومان`,
        });
      }
    });

    await run('شکایت‌ها', async () => {
      if (!this.complaintService) {
        notes.push(`شکایت‌ها: ${ASSISTANT_CARD_LABELS.sectionUnavailable}`);
        return;
      }
      const result = await this.complaintService.listComplaints(userId, {
        status: 'new',
        limit: 1,
        page: 1,
      } as never);
      metrics.push({
        label: ASSISTANT_CARD_LABELS.unansweredComplaints,
        value: this.fmt(result.total ?? 0),
      });
      if ((result.total ?? 0) > 0) {
        rows.push({
          label: ASSISTANT_CARD_LABELS.complaintsCard,
          value: `${result.total} شکایت جدید پاسخ نگرفته است`,
        });
      }
    });

    await run('بدهی‌ها', async () => {
      const result = (await this.orderService.listDebts(userId, {
        status: 'open',
        limit: 1,
      } as never)) as unknown as Record<string, unknown>;
      const count = typeof result.total === 'number' ? result.total : 0;
      metrics.push({
        label: ASSISTANT_CARD_LABELS.debtors,
        value: this.fmt(count),
      });
      if (count > 0) {
        const totals = result.totals as Record<string, unknown> | undefined;
        rows.push({
          label: ASSISTANT_CARD_LABELS.debtsCard,
          value: `${count} بدهی باز${typeof totals?.balance === 'number' ? ` · جمع ${this.fmt(totals.balance)} تومان` : ''}`,
        });
      }
    });

    await run('فروش امروز', async () => {
      const now = new Date();
      const start = startOfLocalDay(now);
      const overview = await this.reportsService.getOverview(userId, {
        from: localDayKey(addLocalDays(start, -6)),
        to: localDayKey(start),
        include: ['sales'],
      });
      const points = overview.sales?.trend.points ?? [];
      const today = points.length ? points[points.length - 1].revenue : 0;
      const previous = overview.sales?.trend.previous.revenue ?? null;
      metrics.push({
        label: ASSISTANT_CARD_LABELS.revenue,
        value: `${this.fmt(today)} تومان`,
      });
      if (previous !== null && previous > 0 && today < previous * 0.8) {
        // A drop is a fact; its cause is not. Hedge, never assert (§۴).
        rows.push({
          label: 'روند فروش',
          value:
            'فروش امروزِ خوانده‌شده کمتر از بازهٔ قبل است؛ علت قطعی از این داده مشخص نیست.',
        });
      }
    });

    return {
      report: simpleReport({
        title: ASSISTANT_CARD_LABELS.briefingCard,
        period: ASSISTANT_CARD_LABELS.today,
        metrics,
        rows,
        footer: notes.length ? notes.join(' ') : undefined,
      }),
      sourceIds: [],
    };
  }

  private async buildAppHelp(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<{
    report?: AssistantReport;
    sourceIds: string[];
    documentHits?: { sourcePath: string; chunkId: string }[];
    noRelevantGuide?: boolean;
  }> {
    const question = asText(args.question).trim();
    const platform = asText(args.platform).trim();
    void userId;
    // Strict-win resolution only: an exact topic, or a distinctive-token
    // score that beats the runner-up. A tie or a stopword-only question
    // resolves to nothing — never first-published, never catalog order.
    const capability = this.knowledgeService?.resolveCatalog(question);
    let hits: Awaited<ReturnType<KnowledgeService['retrieve']>> = [];
    if (this.knowledgeService) {
      try {
        hits = await this.knowledgeService.retrieve(question, { limit: 5 });
      } catch {
        hits = [];
      }
    }
    if (!capability) {
      // Doc-only acceptance requires a STRONG hit: a heading sharing a
      // distinctive token with the question (the same signal as the heading
      // boost in keyword ranking). A weak hit — body-only mention or any
      // positive cosine — must not surface a guide when the catalog tied.
      const questionTokens = new Set(distinctiveKnowledgeTokens(question));
      const hasStrongHit = hits.some((hit) =>
        knowledgeTokens(hit.heading).some((token) => questionTokens.has(token)),
      );
      if (!hasStrongHit) {
        // No relevant guide is a suppression, not a «تأیید نشد» card: the loop
        // pushes no report and no evidence for this tool at all.
        return { noRelevantGuide: true, sourceIds: [], documentHits: [] };
      }
    }
    const metrics: AssistantReportMetric[] = [];
    const rows: { label: string; value: string }[] = [];
    if (capability) {
      const wantMobile = platform === 'mobile';
      if (wantMobile && capability.publishedMobile) {
        metrics.push({
          label: ASSISTANT_CARD_LABELS.foundPath,
          value: capability.mobilePath ?? 'در اپ',
        });
      } else if (!wantMobile && capability.publishedWeb) {
        metrics.push({
          label: ASSISTANT_CARD_LABELS.foundPath,
          value: capability.webPath ?? 'در وب',
        });
      } else if (capability.publishedWeb) {
        metrics.push({
          label: ASSISTANT_CARD_LABELS.foundPath,
          value: capability.webPath ?? 'در وب',
        });
      } else if (capability.publishedMobile) {
        metrics.push({
          label: ASSISTANT_CARD_LABELS.foundPath,
          value: capability.mobilePath ?? 'در اپ',
        });
      } else {
        metrics.push({
          label: ASSISTANT_CARD_LABELS.foundPath,
          value: ASSISTANT_CARD_LABELS.notConfirmed,
        });
      }
      metrics.push({
        label: 'پیش‌نیاز',
        value: capability.prerequisites,
      });
      if (capability.planGate) {
        metrics.push({
          label: 'پلن لازم',
          value: `قابلیت «${capability.planGate}» در پلن فعال باشد (فعال‌بودن برای مجموعهٔ شما جداست)`,
        });
      }
      rows.push({
        label: capability.title,
        value: `${capability.summary} · ${capabilityPlatforms(capability)}`,
      });
    }
    // No accepted capability but real document hits: the guide below is
    // allowed on the documents alone — with NO catalog path metric, because
    // no path/access claim may be made without an accepted capability.
    for (const hit of hits) {
      rows.push({ label: hit.sourcePath, value: hit.heading || 'بخش راهنما' });
    }
    const footerParts: string[] = [];
    if (platform === 'mobile' && capability && !capability.publishedMobile) {
      footerParts.push(
        'این قابلیت در اپ موبایل وجود ندارد؛ مسیر وب جایگزین واقعی است.',
      );
    }
    if (platform === 'web' && capability && !capability.publishedWeb) {
      footerParts.push('این قابلیت در وب وجود ندارد؛ مسیر موبایل را ببینید.');
    }
    return {
      report: simpleReport({
        title: ASSISTANT_CARD_LABELS.helpCard,
        // No period: a guide is not a business window, never «امروز».
        metrics,
        rows,
        footer: footerParts.join(' ') || undefined,
      }),
      sourceIds: [],
      documentHits: hits.map((hit) => ({
        sourcePath: hit.sourcePath,
        chunkId: hit.chunkId,
      })),
    };
  }

  private buildCapabilityLookup(args: Record<string, unknown>): {
    report?: AssistantReport;
    sourceIds: string[];
    noRelevantGuide?: boolean;
  } {
    const topic = asText(args.topic).trim();
    // Strict-win resolution only (exact topic or a distinctive-token score
    // beating the runner-up). A blank, tied or unknown topic is a
    // suppression, never the first catalog row and never a default topic.
    const capability =
      topic && this.knowledgeService
        ? this.knowledgeService.resolveCatalog(topic)
        : undefined;
    if (!capability) {
      return { noRelevantGuide: true, sourceIds: [] };
    }
    return {
      report: simpleReport({
        title: `${ASSISTANT_CARD_LABELS.capabilityCard} · ${capability.title}`,
        // No period: a capability statement is not a business window.
        metrics: [
          {
            label: ASSISTANT_CARD_LABELS.onWeb,
            value: capability.publishedWeb
              ? (capability.webPath ?? 'در وب موجود است')
              : 'وجود ندارد',
          },
          {
            label: ASSISTANT_CARD_LABELS.onMobile,
            value: capability.publishedMobile
              ? (capability.mobilePath ?? 'در اپ موجود است')
              : 'وجود ندارد',
          },
        ],
        rows: [
          { label: 'پیش‌نیاز', value: capability.prerequisites },
          ...(capability.planGate
            ? [
                {
                  label: 'پلن لازم',
                  value: `قابلیت «${capability.planGate}»`,
                },
              ]
            : []),
        ],
        footer:
          'این پاسخ یعنی آوید این قابلیت را دارد؛ فعال‌بودن آن برای مجموعهٔ شما از «وضعیت اشتراک» خوانده می‌شود، نه از این کاتالوگ.',
      }),
      sourceIds: [],
    };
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

  // ------------------------------------------------ expansion write drafts (§۳)
  // Every draft proves the target belongs to this owner and reads its live
  // before-values first (§۶.۱): consent and blast radius are identical.

  private expenseCategoryFa(category: string): string {
    const map: Record<string, string> = {
      rent: 'اجاره',
      utilities: 'قبوض و خدمات',
      supplies: 'ملزومات',
      salaries: 'حقوق',
      marketing: 'بازاریابی',
      other: 'سایر',
    };
    return map[category] ?? category;
  }

  private fmtDateTimeOf(value: unknown): string {
    const at = epochOf(value);
    if (!Number.isFinite(at)) return asText(value);
    const date = new Date(at);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${localDayKey(date)} ساعت ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  private boolFa(value: boolean, on: string, off: string): string {
    return value ? on : off;
  }

  private async buildItemUpdateDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    const itemId = asText(args.itemId);
    const item = await this.itemRepository.findOwnedItemById(userId, itemId);
    if (!item) throw new NotFoundException('menu.item_not_found');
    const supplied = [
      'name',
      'description',
      'price',
      'available',
      'image',
    ].filter((key) => args[key] !== undefined && args[key] !== null);
    if (supplied.length === 0) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }
    const current = item as unknown as Record<string, unknown>;
    const changes = [
      changeRow(ASSISTANT_CARD_LABELS.name, current.name, args.name),
      changeRow(
        ASSISTANT_CARD_LABELS.description,
        current.description,
        args.description,
      ),
      changeRow(
        ASSISTANT_CARD_LABELS.price,
        current.price === undefined
          ? undefined
          : this.fmt(asNumber(current.price)),
        args.price === undefined ? undefined : this.fmt(asNumber(args.price)),
      ),
      args.available === undefined
        ? undefined
        : {
            label: 'وضعیت نمایش',
            from: this.boolFa(
              current.available === true,
              'قابل سفارش',
              'پنهان',
            ),
            to: this.boolFa(
              args.available === true,
              'قابل سفارش',
              'پنهان (بدون حذف)',
            ),
          },
      changeRow('تصویر', current.image, args.image),
    ].filter((row): row is NonNullable<typeof row> => row !== undefined);
    return simpleAction({
      tool: 'item_update',
      title: ASSISTANT_CARD_LABELS.itemUpdated,
      description: `پس از تأیید شما، این فیلدهای «${asText(current.name)}» به‌روز می‌شود. پنهان‌کردن آیتم آن را حذف نمی‌کند.`,
      changes,
      args,
    });
  }

  private async buildMenuUpdateDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    const menu = await this.requireOwnedMenu(userId, asText(args.menuId));
    const supplied = ['name', 'theme', 'description', 'defaultLanguage'].filter(
      (key) => args[key] !== undefined && args[key] !== null,
    );
    if (supplied.length === 0) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }
    const changes = [
      changeRow(ASSISTANT_CARD_LABELS.name, menu.name, args.name),
      args.theme === undefined
        ? undefined
        : changeRow(
            ASSISTANT_CARD_LABELS.theme,
            themeLabelOf(menu.theme),
            themeLabelOf(args.theme),
          ),
      changeRow(
        ASSISTANT_CARD_LABELS.description,
        menu.description,
        args.description,
      ),
      changeRow(
        ASSISTANT_CARD_LABELS.language,
        menu.defaultLanguage,
        args.defaultLanguage,
      ),
    ].filter((row): row is NonNullable<typeof row> => row !== undefined);
    return simpleAction({
      tool: 'menu_update',
      title: ASSISTANT_CARD_LABELS.menuUpdated,
      description: `پس از تأیید شما، منوی «${asText(menu.name)}» به‌روز می‌شود.`,
      changes,
      args,
    });
  }

  private async buildCategoryUpdateDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    const category = await this.requireOwnedCategory(
      userId,
      asText(args.categoryId),
    );
    const row = changeRow(ASSISTANT_CARD_LABELS.name, category.name, args.name);
    return simpleAction({
      tool: 'category_update',
      title: ASSISTANT_CARD_LABELS.categoryUpdated,
      description: 'پس از تأیید شما، نام این دسته‌بندی تغییر می‌کند.',
      changes: row ? [row] : [],
      args,
    });
  }

  private async buildRecipeUpsertDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    const menuItemId = asText(args.menuItemId);
    const item = await this.itemRepository.findOwnedItemById(
      userId,
      menuItemId,
    );
    if (!item) throw new NotFoundException('menu.item_not_found');
    const proposed = this.readProposedRecipe(args);
    if (!proposed) throw new BadRequestException('assistant.invalid_tool_args');
    const resolved = await this.resolveProposedIngredients(
      userId,
      proposed.ingredients,
    );
    let currentCost: string | undefined;
    try {
      const stored = await this.recipeService.getRecipeByMenuItem(
        userId,
        menuItemId,
      );
      if (stored) {
        const cost = await this.recipeService.getRecipeCost(
          userId,
          menuItemId,
          1,
        );
        currentCost = `${this.fmt(asNumber(cost.totalCost))} تومان`;
      }
    } catch {
      // No recorded recipe yet: the cost row stays absent, never invented.
    }
    return simpleAction({
      tool: 'recipe_upsert',
      title: ASSISTANT_CARD_LABELS.recipeUpdated,
      description: `پس از تأیید شما، رسپی «${asText(item.name)}» با مواد انتخاب‌شده ثبت می‌شود. موادی که در انبار نیستند فقط با تیک صریح شما ساخته می‌شوند.`,
      changes: [
        { label: ASSISTANT_CARD_LABELS.name, to: asText(item.name) },
        {
          label: ASSISTANT_CARD_LABELS.ingredientCount,
          to: this.fmt(proposed.ingredients.length),
        },
        ...(currentCost
          ? [
              {
                label: 'هزینهٔ فعلی یک پرس',
                from: currentCost,
                to: 'پس از ثبت دوباره محاسبه می‌شود',
              },
            ]
          : []),
      ],
      args,
      recipe: {
        suggested: proposed.suggested,
        reason: proposed.reason,
        ingredients: resolved,
      },
    });
  }

  private async buildOrderStatusDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    const detail = (await this.orderService.getOrderDetail(
      userId,
      asText(args.orderId),
    )) as unknown as Record<string, unknown>;
    const from = asText(detail.status);
    const to = asText(args.status);
    if (from === to) {
      throw new BadRequestException('assistant.target_not_ready');
    }
    const effect =
      from === 'pending' && to === 'confirmed'
        ? 'تأیید سفارش، موجودی مواد رسپی را از انبار کم می‌کند.'
        : 'وضعیت سفارش در پنل و فید به‌روز می‌شود.';
    return simpleAction({
      tool: 'order_status',
      title: ASSISTANT_CARD_LABELS.orderAdvanced,
      description: `پس از تأیید شما، وضعیت این سفارش پیش می‌رود. ${effect} لغو سفارش از گفتگو انجام نمی‌شود.`,
      changes: [
        {
          label: `سفارش ${asText(detail.orderNumber)}`,
          from,
          to,
        },
        ...(args.note != null
          ? [{ label: ASSISTANT_CARD_LABELS.notes, to: asText(args.note) }]
          : []),
        ...(typeof args.etaMinutes === 'number'
          ? [
              {
                label: 'زمان تقریبی آماده‌سازی',
                to: `${this.fmt(args.etaMinutes)} دقیقه`,
              },
            ]
          : []),
      ],
      args,
    });
  }

  private async buildTableCreateDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    if (!this.tableService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const floorSectionId = asText(args.floorSectionId).trim();
    if (floorSectionId) {
      const sections = await this.tableService.listFloorSections(userId, {
        page: 1,
        limit: 100,
      } as never);
      const found = (
        (sections.items ?? []) as unknown as Record<string, unknown>[]
      ).some((row) => (asId(row._id) || asId(row.id)) === floorSectionId);
      if (!found) throw new NotFoundException('assistant.target_not_found');
    }
    return simpleAction({
      tool: 'table_create',
      title: ASSISTANT_CARD_LABELS.tableCreated,
      description: 'پس از تأیید شما، این میز به نقشهٔ میزها اضافه می‌شود.',
      changes: [
        { label: ASSISTANT_CARD_LABELS.name, to: asText(args.label) },
        { label: 'ظرفیت', to: this.fmt(asNumber(args.capacity)) },
        ...(args.isActive !== undefined
          ? [
              {
                label: 'وضعیت',
                to: this.boolFa(args.isActive === true, 'فعال', 'غیرفعال'),
              },
            ]
          : []),
      ],
      args,
    });
  }

  private async buildTableUpdateDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    if (!this.tableService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const table = (await this.tableService.getById(
      userId,
      asText(args.tableId),
    )) as unknown as Record<string, unknown>;
    const supplied = ['label', 'capacity', 'isActive'].filter(
      (key) => args[key] !== undefined && args[key] !== null,
    );
    if (supplied.length === 0) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }
    const changes = [
      changeRow(ASSISTANT_CARD_LABELS.name, table.label, args.label),
      changeRow(
        'ظرفیت',
        table.capacity === undefined
          ? undefined
          : this.fmt(asNumber(table.capacity)),
        args.capacity === undefined
          ? undefined
          : this.fmt(asNumber(args.capacity)),
      ),
      args.isActive === undefined
        ? undefined
        : {
            label: 'وضعیت',
            from: this.boolFa(table.isActive !== false, 'فعال', 'غیرفعال'),
            to: this.boolFa(
              args.isActive === true,
              'فعال',
              'غیرفعال (قابل برگشت، نه حذف)',
            ),
          },
    ].filter((row): row is NonNullable<typeof row> => row !== undefined);
    return simpleAction({
      tool: 'table_update',
      title: ASSISTANT_CARD_LABELS.tableUpdated,
      description: `پس از تأیید شما، میز «${asText(table.label)}» به‌روز می‌شود.`,
      changes,
      args,
    });
  }

  private async buildReservationCreateDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    if (!this.tableService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const table = (await this.tableService.getById(
      userId,
      asText(args.tableId),
    )) as unknown as Record<string, unknown>;
    return simpleAction({
      tool: 'reservation_create',
      title: ASSISTANT_CARD_LABELS.reservationCreated,
      description:
        'پس از تأیید شما، این رزرو ثبت می‌شود. شماره تماس از گفتگو گرفته نمی‌شود؛ در صورت نیاز در پنل اضافه کنید.',
      changes: [
        { label: 'میز', to: asText(table.label) },
        { label: 'مشتری', to: asText(args.customerName) },
        { label: 'شروع', to: this.fmtDateTimeOf(args.startsAt) },
        { label: 'پایان', to: this.fmtDateTimeOf(args.endsAt) },
        { label: 'تعداد مهمان', to: this.fmt(asNumber(args.partySize)) },
        ...(args.notes != null
          ? [{ label: ASSISTANT_CARD_LABELS.notes, to: asText(args.notes) }]
          : []),
      ],
      args,
    });
  }

  private async buildReservationMoveDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    if (!this.reservationService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const reservation = (await this.reservationService.getById(
      userId,
      asText(args.reservationId),
    )) as unknown as Record<string, unknown>;
    const supplied = [
      'startsAt',
      'endsAt',
      'tableId',
      'partySize',
      'status',
    ].filter((key) => args[key] !== undefined && args[key] !== null);
    if (supplied.length === 0) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }
    let nextTableLabel: string | undefined;
    if (asText(args.tableId) && this.tableService) {
      try {
        const table = (await this.tableService.getById(
          userId,
          asText(args.tableId),
        )) as unknown as Record<string, unknown>;
        nextTableLabel = asText(table.label);
      } catch {
        nextTableLabel = undefined;
      }
    }
    const changes = [
      changeRow(
        'شروع',
        this.fmtDateTimeOf(reservation.startsAt),
        args.startsAt === undefined
          ? this.fmtDateTimeOf(reservation.startsAt)
          : this.fmtDateTimeOf(args.startsAt),
      ),
      changeRow(
        'پایان',
        this.fmtDateTimeOf(reservation.endsAt),
        args.endsAt === undefined
          ? this.fmtDateTimeOf(reservation.endsAt)
          : this.fmtDateTimeOf(args.endsAt),
      ),
      changeRow(
        'تعداد مهمان',
        this.fmt(asNumber(reservation.partySize)),
        args.partySize === undefined
          ? this.fmt(asNumber(reservation.partySize))
          : this.fmt(asNumber(args.partySize)),
      ),
      changeRow(
        ASSISTANT_CARD_LABELS.statusLabel,
        reservation.status,
        args.status,
      ),
      ...(nextTableLabel
        ? [
            {
              label: 'میز',
              from: asText(reservation.tableId),
              to: nextTableLabel,
            },
          ]
        : []),
    ].filter((row): row is NonNullable<typeof row> => row !== undefined);
    return simpleAction({
      tool: 'reservation_move',
      title: ASSISTANT_CARD_LABELS.reservationUpdated,
      description: `پس از تأیید شما، رزرو ${asText(reservation.customerName)} تغییر می‌کند. لغو رزرو از گفتگو انجام نمی‌شود.`,
      changes,
      args,
    });
  }

  /** Purchase lines with every name resolved to an owned inventory id. */
  private async resolvePurchaseItems(
    userId: string,
    rawItems: unknown,
  ): Promise<{
    items: { itemId: string; qty: number; unit: string; unitPrice: number }[];
    names: string[];
  }> {
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }
    const items: {
      itemId: string;
      qty: number;
      unit: string;
      unitPrice: number;
    }[] = [];
    const names: string[] = [];
    for (const raw of rawItems as Record<string, unknown>[]) {
      const name = asText(raw.itemName).trim();
      let itemId = asText(raw.itemId);
      if (name && !itemId) {
        itemId = await this.resolveInventoryItemId(
          userId,
          name,
          undefined,
          true,
        );
      }
      const detail = await this.requireOwnedInventoryItem(userId, itemId);
      names.push(asText(detail.item?.name) || name);
      items.push({
        itemId,
        qty: asNumber(raw.qty),
        unit: asText(raw.unit),
        unitPrice: asNumber(raw.unitPrice),
      });
    }
    return { items, names };
  }

  private async buildPurchaseCreateDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    if (!this.purchaseOrderService || !this.supplierService) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }
    const supplier = await this.supplierService.getById(
      userId,
      asText(args.supplierId),
    );
    const { items, names } = await this.resolvePurchaseItems(
      userId,
      args.items,
    );
    const total = items.reduce(
      (sum, item) => sum + item.qty * item.unitPrice,
      0,
    );
    const resolvedArgs: Record<string, unknown> = {
      ...args,
      supplierId: asText(args.supplierId),
      items: items.map((item, index) => ({
        itemId: item.itemId,
        qty: item.qty,
        unit: item.unit,
        unitPrice: item.unitPrice,
        ...(names[index] ? { itemName: names[index] } : {}),
      })),
    };
    delete resolvedArgs.supplierName;
    return simpleAction({
      tool: 'purchase_order_create',
      title: ASSISTANT_CARD_LABELS.purchaseCreated,
      description: ASSISTANT_CARD_LABELS.purchaseCreatedBody,
      changes: [
        { label: 'تأمین‌کننده', to: asText(supplier.name) },
        ...items.map((item, index) => ({
          label: names[index] || item.itemId,
          to: `${item.qty} ${item.unit} × ${this.fmt(item.unitPrice)} تومان`,
        })),
        {
          label: ASSISTANT_CARD_LABELS.orderTotal,
          to: `${this.fmt(total)} تومان (پیش‌نمایش)`,
        },
      ],
      args: resolvedArgs,
    });
  }

  private async buildPurchaseApproveDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    if (!this.purchaseOrderService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const order = (await this.purchaseOrderService.getById(
      userId,
      asText(args.purchaseOrderId),
    )) as unknown as Record<string, unknown>;
    if (order.status !== 'draft') {
      throw new BadRequestException('assistant.target_not_ready');
    }
    return simpleAction({
      tool: 'purchase_order_approve',
      title: ASSISTANT_CARD_LABELS.purchaseApproved,
      description:
        'پس از تأیید شما، این سفارش خرید در وضعیت «تأییدشده» قرار می‌گیرد. چیزی برای تأمین‌کننده ارسال نمی‌شود.',
      changes: [
        {
          label: 'تأمین‌کننده',
          to: asText(order.supplierName),
        },
        {
          label: ASSISTANT_CARD_LABELS.statusLabel,
          from: 'draft',
          to: 'approved',
        },
        {
          label: ASSISTANT_CARD_LABELS.orderTotal,
          to: `${this.fmt(asNumber(order.totalAmount))} تومان`,
        },
      ],
      args,
    });
  }

  private async buildPurchaseReceiveDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    if (!this.purchaseOrderService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const order = (await this.purchaseOrderService.getById(
      userId,
      asText(args.purchaseOrderId),
    )) as unknown as Record<string, unknown>;
    if (order.status !== 'approved' && order.status !== 'partially_received') {
      throw new BadRequestException('assistant.target_not_ready');
    }
    const lines = (order.items ?? []) as Record<string, unknown>[];
    const byId = new Map(lines.map((line) => [asId(line.id), line]));
    const rawItems = Array.isArray(args.items)
      ? (args.items as Record<string, unknown>[])
      : [];
    if (rawItems.length === 0) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }
    const changes: AssistantActionChange[] = [];
    let receivedValue = 0;
    for (const raw of rawItems) {
      const line = byId.get(asText(raw.purchaseOrderItemId));
      if (!line) throw new NotFoundException('assistant.target_not_found');
      const qty = asNumber(raw.qty);
      receivedValue += qty * asNumber(line.unitPrice);
      changes.push({
        label: asText(line.itemName),
        from: `دریافت‌شده ${asNumber(line.receivedQty)} از ${asNumber(line.orderedQty)}`,
        to: `دریافت ${qty} ${asText(line.unit)}`,
      });
    }
    return simpleAction({
      tool: 'purchase_receive',
      title: ASSISTANT_CARD_LABELS.purchaseReceived,
      description:
        'پس از تأیید شما، این مقادیر به موجودی انبار اضافه می‌شود. ثبت دریافت تکراری با همان کلید انجام نمی‌شود.',
      changes: [
        ...changes,
        {
          label: 'ارزش دریافتی (پیش‌نمایش)',
          to: `${this.fmt(receivedValue)} تومان`,
        },
      ],
      // Server-stamped idempotency key: the model never sets it (§۶.۳).
      args: { ...args, idempotencyKey: randomUUID() },
    });
  }

  private async buildRegisterUpdateDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    if (!this.cashRegisterService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const register = (await this.cashRegisterService.findById(
      userId,
      asText(args.registerId),
    )) as unknown as Record<string, unknown>;
    const supplied = ['name', 'location', 'isActive'].filter(
      (key) => args[key] !== undefined && args[key] !== null,
    );
    if (supplied.length === 0) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }
    const changes = [
      changeRow(ASSISTANT_CARD_LABELS.name, register.name, args.name),
      changeRow('موقعیت', register.location, args.location),
      args.isActive === undefined
        ? undefined
        : {
            label: 'وضعیت',
            from: this.boolFa(register.isActive !== false, 'فعال', 'غیرفعال'),
            to: this.boolFa(
              args.isActive === true,
              'فعال',
              'غیرفعال (قابل برگشت، نه حذف)',
            ),
          },
    ].filter((row): row is NonNullable<typeof row> => row !== undefined);
    return simpleAction({
      tool: 'cash_register_update',
      title: ASSISTANT_CARD_LABELS.registerUpdated,
      description: `پس از تأیید شما، صندوق «${asText(register.name)}» به‌روز می‌شود.`,
      changes,
      args,
    });
  }

  private async buildShiftStartDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    if (!this.shiftService || !this.cashRegisterService) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }
    const register = (await this.cashRegisterService.findById(
      userId,
      asText(args.registerId),
    )) as unknown as Record<string, unknown>;
    const open = await this.shiftService.getOpenOwnerShift(userId);
    if (open.shift) {
      throw new BadRequestException('assistant.shift_already_open');
    }
    return simpleAction({
      tool: 'shift_start',
      title: ASSISTANT_CARD_LABELS.shiftStarted,
      description:
        'پس از تأیید شما، یک شیفت به نام مالک روی این صندوق باز می‌شود. این کار شیفتی برای کارمند باز نمی‌کند.',
      changes: [
        {
          label: ASSISTANT_CARD_LABELS.registerCard,
          to: asText(register.name),
        },
        {
          label: 'نقد آغازین',
          to: `${this.fmt(asNumber(args.openingCash))} تومان`,
        },
      ],
      args,
    });
  }

  private async buildShiftEndDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    if (!this.shiftService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const open = await this.shiftService.getOpenOwnerShift(userId);
    const shift = open.shift as Record<string, unknown> | null;
    if (!shift) {
      throw new NotFoundException('assistant.no_open_shift');
    }
    const expectedCash = asNumber(shift.expectedCash);
    const closingCash = asNumber(args.closingCash);
    return simpleAction({
      tool: 'shift_end',
      title: ASSISTANT_CARD_LABELS.shiftEnded,
      description: ASSISTANT_CARD_LABELS.shiftEndBody,
      changes: [
        {
          label: ASSISTANT_CARD_LABELS.expectedCash,
          to: `${this.fmt(expectedCash)} تومان`,
        },
        {
          label: 'نقد شمارش‌شدهٔ شما',
          to: `${this.fmt(closingCash)} تومان`,
        },
        {
          label: ASSISTANT_CARD_LABELS.discrepancy,
          to: `${this.fmt(closingCash - expectedCash)} تومان (پیش‌نمایش)`,
        },
      ],
      // Server-stamped live expectation: execute refuses when cash moved (§۶.۲).
      args: { ...args, expectedCash },
      risk: 3,
    });
  }

  private async buildExpenseUpdateDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    if (!this.expenseService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const expense = (await this.expenseService.getById(
      userId,
      asText(args.expenseId),
    )) as unknown as Record<string, unknown>;
    const supplied = ['category', 'amount', 'date', 'note'].filter(
      (key) => args[key] !== undefined && args[key] !== null,
    );
    if (supplied.length === 0) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }
    const changes = [
      args.category === undefined
        ? undefined
        : changeRow(
            'دسته',
            this.expenseCategoryFa(asText(expense.category)),
            this.expenseCategoryFa(asText(args.category)),
          ),
      args.amount === undefined
        ? undefined
        : changeRow(
            'مبلغ',
            `${this.fmt(asNumber(expense.amount))} تومان`,
            `${this.fmt(asNumber(args.amount))} تومان`,
          ),
      changeRow(
        'تاریخ',
        asText(expense.date).slice(0, 10),
        args.date === undefined ? undefined : asText(args.date).slice(0, 10),
      ),
      changeRow(ASSISTANT_CARD_LABELS.notes, expense.note, args.note),
    ].filter((row): row is NonNullable<typeof row> => row !== undefined);
    return simpleAction({
      tool: 'expense_update',
      title: ASSISTANT_CARD_LABELS.expenseUpdated,
      description: 'پس از تأیید شما، این هزینه ویرایش می‌شود.',
      changes,
      args,
    });
  }

  private async buildComplaintReplyDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    if (!this.complaintService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const complaint = (await this.complaintService.getComplaintDetail(
      userId,
      asText(args.complaintId),
    )) as unknown as Record<string, unknown>;
    return simpleAction({
      tool: 'complaint_reply',
      title: ASSISTANT_CARD_LABELS.complaintReplied,
      description:
        'پس از تأیید شما، این پاسخ روی شکایت ثبت می‌شود. ارسال پیامک یا ایمیل به مشتری از گفتگو انجام نمی‌شود.',
      changes: [
        { label: 'نوع شکایت', to: asText(complaint.type) },
        { label: 'پاسخ شما', to: asText(args.reply) },
        ...(args.status != null
          ? [
              {
                label: ASSISTANT_CARD_LABELS.statusLabel,
                from: asText(complaint.status),
                to: asText(args.status),
              },
            ]
          : []),
      ],
      args,
    });
  }

  /** The rating a visibility change names, with its item context for verify. */
  private async resolveRatingContext(
    userId: string,
    args: Record<string, unknown>,
    pending?: {
      tool: string;
      args: Record<string, unknown>;
      arg: string;
      appendToItemIds?: boolean;
    },
  ): Promise<{
    itemId: string;
    rating: { id: string; stars: number; comment: string; visible: boolean };
  }> {
    if (!this.ratingsService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const wantedId = asText(args.ratingId).trim();
    const itemId = asText(args.itemId).trim();
    const readItem = async (id: string) => {
      const aggregate = await this.ratingsService?.listOwnerRatings(
        userId,
        id,
        {
          pageNumber: 1,
          pageSize: 100,
        },
      );
      return aggregate;
    };
    if (itemId) {
      const aggregate = await readItem(itemId);
      const items = (aggregate?.items ?? []) as unknown as Record<
        string,
        unknown
      >[];
      if (wantedId) {
        const found = items.find((row) => asId(row.id) === wantedId);
        if (!found) throw new NotFoundException('assistant.target_not_found');
        return {
          itemId,
          rating: {
            id: wantedId,
            stars: asNumber(found.stars),
            comment: asText(found.comment),
            visible: found.visible === true,
          },
        };
      }
      const stars = typeof args.stars === 'number' ? args.stars : undefined;
      const candidates = items.filter(
        (row) => stars === undefined || asNumber(row.stars) === stars,
      );
      const matches = candidates.map((row) => ({
        id: asId(row.id),
        label: `${asNumber(row.stars)} ستاره`,
        hint: asText(row.createdAt),
      }));
      const id = this.oneTarget(matches, pending);
      const found = candidates.find((row) => asId(row.id) === id) as Record<
        string,
        unknown
      >;
      return {
        itemId,
        rating: {
          id,
          stars: asNumber(found.stars),
          comment: asText(found.comment),
          visible: found.visible === true,
        },
      };
    }
    if (wantedId) {
      // No item context: walk the owner's items (bounded) for the rating.
      const trees = await this.ownedTrees(userId);
      let walked = 0;
      for (const tree of trees) {
        for (const category of tree.categories ?? []) {
          for (const item of category.items ?? []) {
            if (++walked > 100) break;
            const aggregate = await readItem(item.id);
            const found = (
              (aggregate?.items ?? []) as unknown as Record<string, unknown>[]
            ).find((row) => asId(row.id) === wantedId);
            if (found) {
              return {
                itemId: item.id,
                rating: {
                  id: wantedId,
                  stars: asNumber(found.stars),
                  comment: asText(found.comment),
                  visible: found.visible === true,
                },
              };
            }
          }
        }
      }
    }
    throw new NotFoundException('assistant.target_not_found');
  }

  private async buildRatingVisibilityDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    const { itemId, rating } = await this.resolveRatingContext(userId, args, {
      tool: 'rating_visibility',
      args: { ...args },
      arg: 'ratingId',
    });
    const visible = args.visible === true;
    return simpleAction({
      tool: 'rating_visibility',
      title: ASSISTANT_CARD_LABELS.ratingVisibility,
      description:
        'پس از تأیید شما، نمایش این امتیاز تغییر می‌کند. ستاره و متن نظر دست‌کاری نمی‌شود.',
      changes: [
        { label: 'امتیاز', to: `${rating.stars} ستاره` },
        ...(rating.comment
          ? [{ label: 'نظر مشتری', to: rating.comment.slice(0, 120) }]
          : []),
        {
          label: 'نمایش',
          from: rating.visible ? 'نمایش داده می‌شود' : 'پنهان است',
          to: visible ? 'نمایش داده می‌شود' : 'پنهان می‌شود',
        },
      ],
      args: { ...args, itemId, ratingId: rating.id },
    });
  }

  private async buildEmployeeAssignDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    if (!this.employeeService || !this.cashRegisterService) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }
    const detail = await this.employeeService.get(
      userId,
      asText(args.employeeId),
    );
    const employee = (detail.employee ?? detail) as unknown as Record<
      string,
      unknown
    >;
    const registers = await this.cashRegisterService.list(userId);
    const names = new Map<string, string>();
    for (const row of (registers.items ?? []) as unknown as Record<
      string,
      unknown
    >[]) {
      names.set(asId(row._id) || asId(row.id), asText(row.name));
    }
    const beforeIds = Array.isArray(employee.cashRegisters)
      ? (employee.cashRegisters as unknown[]).map((link) =>
          typeof link === 'string'
            ? link
            : asText((link as Record<string, unknown>)?.cashRegisterId) ||
              asId((link as Record<string, unknown>)?.id),
        )
      : [];
    const afterIds = Array.isArray(args.registerIds)
      ? (args.registerIds as string[])
      : [];
    const labelOf = (ids: string[]) =>
      ids.map((id) => names.get(id) ?? id).join('، ') || 'هیچ‌کدام';
    return simpleAction({
      tool: 'employee_register_assign',
      title: ASSISTANT_CARD_LABELS.employeeAssign,
      description: ASSISTANT_CARD_LABELS.assignBody,
      changes: [
        { label: 'کارمند', to: asText(employee.name) },
        { label: 'صندوق‌ها (قبل)', to: labelOf(beforeIds) },
        { label: 'صندوق‌ها (بعد)', to: labelOf(afterIds) },
      ],
      args,
      risk: 3,
    });
  }

  private async buildDebtSettleDraft(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<AssistantActionProposal> {
    const detail = (await this.orderService.getDebtDetail(
      userId,
      asText(args.orderId),
    )) as unknown as Record<string, unknown>;
    const debt = (detail.debt ?? {}) as Record<string, unknown>;
    const order = (detail.order ?? {}) as Record<string, unknown>;
    const balance = asNumber(debt.balance);
    const amount = asNumber(args.amount);
    if (balance <= 0) {
      throw new BadRequestException('assistant.target_not_ready');
    }
    if (amount <= 0 || amount > balance) {
      throw new BadRequestException('assistant.invalid_tool_args');
    }
    return simpleAction({
      tool: 'debt_settle',
      title: ASSISTANT_CARD_LABELS.debtSettled,
      description: ASSISTANT_CARD_LABELS.debtSettleBody,
      changes: [
        { label: 'مشتری', to: asText(order.customerName) },
        { label: 'سفارش', to: asText(order.orderNumber) },
        {
          label: 'ماندهٔ قبل',
          to: `${this.fmt(balance)} تومان`,
        },
        {
          label: 'مبلغ تسویه',
          to: `${this.fmt(amount)} تومان`,
        },
        {
          label: 'ماندهٔ پس از تسویه',
          to: `${this.fmt(balance - amount)} تومان`,
        },
      ],
      // Server-stamped live balance: a changed balance forces a fresh preview.
      args: { ...args, expectedBalance: balance },
      risk: 3,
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

  // ------------------------------------------------ expansion writes (§۳/§۶)
  // Every apply re-proves ownership/state, writes through the owning service,
  // re-reads the row, and only then may report success. A committed write
  // whose proof disagrees keeps its claim and audits (failedAfterCommit).

  private proofFailedWrite(
    audits: WriteAudit[],
    verifiedAt: string,
    before?: Record<string, unknown>,
    after?: Record<string, unknown>,
  ): WriteResult {
    return {
      ok: false,
      message: this.i18n.t('assistant.post_verify_failed'),
      audits,
      verifiedAt,
      ...(before ? { before } : {}),
      ...(after ? { after } : {}),
      failedAfterCommit: 'assistant.post_verify_failed',
    };
  }

  private suppliedPatch(
    args: Record<string, unknown>,
    fields: string[],
  ): Record<string, unknown> {
    const patch: Record<string, unknown> = {};
    for (const field of fields) {
      if (args[field] !== undefined && args[field] !== null) {
        patch[field] = args[field];
      }
    }
    return patch;
  }

  private async applyItemUpdate(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    const itemId = asText(args.itemId);
    const beforeRow = await this.itemRepository.findOwnedItemById(
      userId,
      itemId,
    );
    if (!beforeRow) throw new NotFoundException('menu.item_not_found');
    const before = beforeRow as unknown as Record<string, unknown>;
    const patch = this.suppliedPatch(args, [
      'name',
      'description',
      'price',
      'available',
      'image',
    ]);
    await this.menuService.updateItem(userId, {
      itemId,
      ...patch,
    } as never);
    const verifiedAt = new Date().toISOString();
    const afterRow = await this.itemRepository.findOwnedItemById(
      userId,
      itemId,
    );
    const after = (afterRow ?? {}) as unknown as Record<string, unknown>;
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('item_update'),
        targetType: 'item',
        targetId: itemId,
        before: {
          name: before.name,
          price: before.price,
          available: before.available,
        },
        after: {
          name: after.name,
          price: after.price,
          available: after.available,
        },
      },
    ];
    const mismatch =
      !afterRow ||
      ('name' in patch && asText(after.name) !== asText(patch.name)) ||
      ('price' in patch && asNumber(after.price) !== asNumber(patch.price)) ||
      ('available' in patch && after.available !== patch.available);
    if (mismatch) {
      return this.proofFailedWrite(audits, verifiedAt, { itemId }, { itemId });
    }
    return this.executed(audits, verifiedAt, { itemId }, { itemId });
  }

  private async applyMenuUpdate(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    const menuId = asText(args.menuId);
    const beforeMenu = await this.requireOwnedMenu(userId, menuId);
    const patch = this.suppliedPatch(args, [
      'name',
      'theme',
      'description',
      'defaultLanguage',
    ]);
    await this.menuService.updateMenu(userId, {
      id: menuId,
      ...patch,
    } as never);
    const verifiedAt = new Date().toISOString();
    const afterMenu = await this.requireOwnedMenu(userId, menuId);
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('menu_update'),
        targetType: 'menu',
        targetId: menuId,
        before: { name: beforeMenu.name, theme: beforeMenu.theme },
        after: { name: afterMenu.name, theme: afterMenu.theme },
      },
    ];
    const mismatch =
      ('name' in patch && afterMenu.name !== patch.name) ||
      ('theme' in patch && afterMenu.theme !== patch.theme);
    if (mismatch) return this.proofFailedWrite(audits, verifiedAt);
    return this.executed(audits, verifiedAt, { menuId }, { menuId });
  }

  private async applyCategoryUpdate(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    const categoryId = asText(args.categoryId);
    const before = await this.requireOwnedCategory(userId, categoryId);
    await this.menuService.updateCategory(userId, {
      categoryId,
      name: asText(args.name).trim(),
    } as never);
    const verifiedAt = new Date().toISOString();
    const after = await this.requireOwnedCategory(userId, categoryId);
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('category_update'),
        targetType: 'category',
        targetId: categoryId,
        before: { name: before.name },
        after: { name: after.name },
      },
    ];
    if (after.name !== asText(args.name).trim()) {
      return this.proofFailedWrite(audits, verifiedAt);
    }
    return this.executed(audits, verifiedAt, { categoryId }, { categoryId });
  }

  private async applyRecipeUpsert(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    const menuItemId = asText(args.menuItemId);
    const item = await this.itemRepository.findOwnedItemById(
      userId,
      menuItemId,
    );
    if (!item) throw new NotFoundException('menu.item_not_found');
    const recipe = this.readExecuteRecipe(args.recipe);
    if (!recipe || recipe.create !== true || recipe.ingredients.length === 0) {
      throw new BadRequestException('assistant.recipe_ingredient_missing');
    }
    const audits: WriteAudit[] = [];
    const createdIngredientIds: string[] = [];
    let ingredients: { inventoryItemId: string; qty: number; unit: string }[];
    try {
      ingredients = await this.resolveExecuteIngredients(
        userId,
        recipe,
        audits,
        createdIngredientIds,
      );
    } catch (error) {
      for (const createdId of createdIngredientIds) {
        try {
          await this.inventoryService.deleteItem(userId, createdId);
        } catch {
          // Best-effort rollback, same as menu_item's recipe step.
        }
      }
      throw error;
    }
    const written = await this.recipeService.upsertRecipe(userId, {
      menuItemId,
      ingredients,
      notes: '',
    });
    const verifiedAt = new Date().toISOString();
    audits.push({
      action: assistantAuditAction('recipe_upsert'),
      targetType: 'item',
      targetId: menuItemId,
      after: { ingredients: ingredients.length },
    });
    for (const createdId of createdIngredientIds) {
      audits.push({
        action: assistantAuditAction('inventory_create'),
        targetType: 'inventory',
        targetId: createdId,
      });
    }
    if (!written?.recipeId) {
      return this.proofFailedWrite(audits, verifiedAt, {}, {});
    }
    const stored = await this.recipeService.getRecipeByMenuItem(
      userId,
      menuItemId,
    );
    const storedCount = (stored?.recipe?.ingredients ?? []).length;
    if (storedCount !== ingredients.length) {
      return this.proofFailedWrite(audits, verifiedAt, {}, {});
    }
    return this.executed(
      audits,
      verifiedAt,
      { menuItemId },
      { menuItemId, ingredients: ingredients.length },
    );
  }

  private async applyOrderStatus(
    userId: string,
    args: Record<string, unknown>,
    requestId?: string,
  ): Promise<WriteResult> {
    const orderId = asText(args.orderId);
    const before = (await this.orderService.getOrderDetail(
      userId,
      orderId,
    )) as unknown as Record<string, unknown>;
    const to = asText(args.status);
    if (asText(before.status) === to) {
      throw new BadRequestException('assistant.target_not_ready');
    }
    await this.orderService.changeStatus(
      userId,
      orderId,
      to,
      args.note !== undefined ? asText(args.note) : undefined,
      undefined,
      undefined,
      typeof args.etaMinutes === 'number' ? args.etaMinutes : undefined,
      requestId,
    );
    const verifiedAt = new Date().toISOString();
    const after = (await this.orderService.getOrderDetail(
      userId,
      orderId,
    )) as unknown as Record<string, unknown>;
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('order_status'),
        targetType: 'order',
        targetId: orderId,
        before: { status: before.status, orderNumber: before.orderNumber },
        after: { status: after.status, orderNumber: after.orderNumber },
      },
    ];
    if (asText(after.status) !== to) {
      return this.proofFailedWrite(audits, verifiedAt);
    }
    return this.executed(
      audits,
      verifiedAt,
      { orderId },
      { orderId, status: to },
    );
  }

  private async applyTableCreate(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    if (!this.tableService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const created = (await this.tableService.create(userId, {
      label: asText(args.label).trim(),
      capacity: asNumber(args.capacity),
      ...(args.isActive !== undefined
        ? { isActive: args.isActive === true }
        : {}),
      ...(asText(args.floorSectionId).trim()
        ? { floorSectionId: asText(args.floorSectionId) }
        : {}),
    } as never)) as unknown as Record<string, unknown>;
    const tableId = asId(created._id) || asId(created.id);
    const verifiedAt = new Date().toISOString();
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('table_create'),
        targetType: 'table',
        targetId: tableId,
        after: { label: created.label, capacity: created.capacity },
      },
    ];
    let verified = false;
    if (tableId) {
      try {
        const reread = (await this.tableService.getById(
          userId,
          tableId,
        )) as unknown as Record<string, unknown>;
        verified =
          asText(reread.label) === asText(created.label) &&
          asNumber(reread.capacity) === asNumber(created.capacity);
      } catch {
        verified = false;
      }
    }
    if (!verified) return this.proofFailedWrite(audits, verifiedAt);
    return this.executed(audits, verifiedAt, {}, { tableId });
  }

  private async applyTableUpdate(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    if (!this.tableService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const tableId = asText(args.tableId);
    const before = (await this.tableService.getById(
      userId,
      tableId,
    )) as unknown as Record<string, unknown>;
    const patch = this.suppliedPatch(args, ['label', 'capacity', 'isActive']);
    await this.tableService.update(userId, { id: tableId, ...patch } as never);
    const verifiedAt = new Date().toISOString();
    const after = (await this.tableService.getById(
      userId,
      tableId,
    )) as unknown as Record<string, unknown>;
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('table_update'),
        targetType: 'table',
        targetId: tableId,
        before: { label: before.label, capacity: before.capacity },
        after: { label: after.label, capacity: after.capacity },
      },
    ];
    const mismatch =
      ('label' in patch && asText(after.label) !== asText(patch.label)) ||
      ('capacity' in patch &&
        asNumber(after.capacity) !== asNumber(patch.capacity));
    if (mismatch) return this.proofFailedWrite(audits, verifiedAt);
    return this.executed(audits, verifiedAt, { tableId }, { tableId });
  }

  private async applyReservationCreate(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    if (!this.reservationService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const created = (await this.reservationService.create(userId, {
      tableId: asText(args.tableId),
      customerName: asText(args.customerName).trim(),
      startsAt: asText(args.startsAt),
      endsAt: asText(args.endsAt),
      partySize: asNumber(args.partySize),
      ...(args.notes != null ? { notes: asText(args.notes) } : {}),
    } as never)) as unknown as Record<string, unknown>;
    const reservationId = asId(created._id) || asId(created.id);
    const verifiedAt = new Date().toISOString();
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('reservation_create'),
        targetType: 'reservation',
        targetId: reservationId,
        after: {
          tableId: args.tableId,
          startsAt: args.startsAt,
          endsAt: args.endsAt,
          partySize: args.partySize,
        },
      },
    ];
    let verified = false;
    if (reservationId) {
      try {
        const reread = (await this.reservationService.getById(
          userId,
          reservationId,
        )) as unknown as Record<string, unknown>;
        verified =
          epochOf(reread.startsAt) === epochOf(args.startsAt) &&
          asNumber(reread.partySize) === asNumber(args.partySize);
      } catch {
        verified = false;
      }
    }
    if (!verified) return this.proofFailedWrite(audits, verifiedAt);
    return this.executed(audits, verifiedAt, {}, { reservationId });
  }

  private async applyReservationMove(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    if (!this.reservationService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const reservationId = asText(args.reservationId);
    const before = (await this.reservationService.getById(
      userId,
      reservationId,
    )) as unknown as Record<string, unknown>;
    const patch = this.suppliedPatch(args, [
      'startsAt',
      'endsAt',
      'tableId',
      'partySize',
      'status',
    ]);
    await this.reservationService.update(userId, {
      id: reservationId,
      ...patch,
    } as never);
    const verifiedAt = new Date().toISOString();
    const after = (await this.reservationService.getById(
      userId,
      reservationId,
    )) as unknown as Record<string, unknown>;
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('reservation_move'),
        targetType: 'reservation',
        targetId: reservationId,
        before: { startsAt: before.startsAt, status: before.status },
        after: { startsAt: after.startsAt, status: after.status },
      },
    ];
    const mismatch =
      ('partySize' in patch &&
        asNumber(after.partySize) !== asNumber(patch.partySize)) ||
      ('status' in patch && asText(after.status) !== asText(patch.status)) ||
      ('startsAt' in patch &&
        epochOf(after.startsAt) !== epochOf(patch.startsAt));
    if (mismatch) return this.proofFailedWrite(audits, verifiedAt);
    return this.executed(
      audits,
      verifiedAt,
      { reservationId },
      { reservationId },
    );
  }

  private async applyPurchaseCreate(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    if (!this.purchaseOrderService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const items = (Array.isArray(args.items) ? args.items : []) as Record<
      string,
      unknown
    >[];
    const created = (await this.purchaseOrderService.create(userId, {
      supplierId: asText(args.supplierId),
      items: items.map((item) => ({
        itemId: asText(item.itemId),
        qty: asNumber(item.qty),
        unit: asText(item.unit),
        unitPrice: asNumber(item.unitPrice),
      })),
      ...(args.notes != null ? { notes: asText(args.notes) } : {}),
      ...(args.expectedAt != null
        ? { expectedAt: asText(args.expectedAt) }
        : {}),
    } as never)) as unknown as Record<string, unknown>;
    const purchaseOrderId = asId(created.id) || asId(created._id);
    const verifiedAt = new Date().toISOString();
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('purchase_order_create'),
        targetType: 'inventory',
        targetId: purchaseOrderId,
        after: { status: created.status, totalAmount: created.totalAmount },
      },
    ];
    let verified = false;
    if (purchaseOrderId) {
      try {
        const reread = (await this.purchaseOrderService.getById(
          userId,
          purchaseOrderId,
        )) as unknown as Record<string, unknown>;
        verified =
          reread.status === 'draft' &&
          ((reread.items ?? []) as unknown[]).length === items.length;
      } catch {
        verified = false;
      }
    }
    if (!verified) return this.proofFailedWrite(audits, verifiedAt);
    return this.executed(audits, verifiedAt, {}, { purchaseOrderId });
  }

  private async applyPurchaseApprove(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    if (!this.purchaseOrderService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const purchaseOrderId = asText(args.purchaseOrderId);
    // State re-proven at execute time (§۶.۲): an order approved meanwhile is
    // a fresh-preview situation, not a silent second approval.
    const before = (await this.purchaseOrderService.getById(
      userId,
      purchaseOrderId,
    )) as unknown as Record<string, unknown>;
    if (before.status !== 'draft') {
      throw new BadRequestException('assistant.target_not_ready');
    }
    await this.purchaseOrderService.approve(userId, {
      purchaseOrderId,
    } as never);
    const verifiedAt = new Date().toISOString();
    const after = (await this.purchaseOrderService.getById(
      userId,
      purchaseOrderId,
    )) as unknown as Record<string, unknown>;
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('purchase_order_approve'),
        targetType: 'inventory',
        targetId: purchaseOrderId,
        before: { status: before.status },
        after: { status: after.status },
      },
    ];
    if (after.status !== 'approved') {
      return this.proofFailedWrite(audits, verifiedAt);
    }
    return this.executed(
      audits,
      verifiedAt,
      { purchaseOrderId },
      { purchaseOrderId },
    );
  }

  private async applyPurchaseReceive(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    if (!this.purchaseOrderService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const purchaseOrderId = asText(args.purchaseOrderId);
    const before = (await this.purchaseOrderService.getById(
      userId,
      purchaseOrderId,
    )) as unknown as Record<string, unknown>;
    const beforeLines = new Map(
      ((before.items ?? []) as Record<string, unknown>[]).map((line) => [
        asId(line.id),
        asNumber(line.receivedQty),
      ]),
    );
    const items = (Array.isArray(args.items) ? args.items : []) as Record<
      string,
      unknown
    >[];
    await this.purchaseOrderService.receive(
      userId,
      {
        purchaseOrderId,
        idempotencyKey: asText(args.idempotencyKey),
        items: items.map((item) => ({
          purchaseOrderItemId: asText(item.purchaseOrderItemId),
          qty: asNumber(item.qty),
          ...(item.expiryDate != null
            ? { expiryDate: asText(item.expiryDate) }
            : {}),
          ...(item.batchNumber != null
            ? { batchNumber: asText(item.batchNumber) }
            : {}),
        })),
      } as never,
      userId,
    );
    const verifiedAt = new Date().toISOString();
    const after = (await this.purchaseOrderService.getById(
      userId,
      purchaseOrderId,
    )) as unknown as Record<string, unknown>;
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('purchase_receive'),
        targetType: 'inventory',
        targetId: purchaseOrderId,
        before: { status: before.status },
        after: { status: after.status },
      },
    ];
    const afterLines = new Map(
      ((after.items ?? []) as Record<string, unknown>[]).map((line) => [
        asId(line.id),
        asNumber(line.receivedQty),
      ]),
    );
    const mismatch = items.some((item) => {
      const lineId = asText(item.purchaseOrderItemId);
      const beforeQty = beforeLines.get(lineId) ?? 0;
      const afterQty = afterLines.get(lineId) ?? 0;
      return afterQty < beforeQty + asNumber(item.qty);
    });
    if (mismatch) return this.proofFailedWrite(audits, verifiedAt);
    return this.executed(
      audits,
      verifiedAt,
      { purchaseOrderId },
      { purchaseOrderId },
    );
  }

  private async applyRegisterCreate(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    if (!this.cashRegisterService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const created = (await this.cashRegisterService.create(userId, {
      name: asText(args.name).trim(),
      ...(args.location != null ? { location: asText(args.location) } : {}),
    } as never)) as unknown as Record<string, unknown>;
    const register = (created.cashRegister ?? created) as Record<
      string,
      unknown
    >;
    const registerId = asId(register._id) || asId(register.id);
    const verifiedAt = new Date().toISOString();
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('cash_register_create'),
        targetType: 'assistant',
        targetId: registerId,
        after: { name: register.name },
      },
    ];
    let verified = false;
    if (registerId) {
      try {
        const reread = (await this.cashRegisterService.findById(
          userId,
          registerId,
        )) as unknown as Record<string, unknown>;
        verified = asText(reread.name) === asText(args.name).trim();
      } catch {
        verified = false;
      }
    }
    if (!verified) return this.proofFailedWrite(audits, verifiedAt);
    return this.executed(audits, verifiedAt, {}, { registerId });
  }

  private async applyRegisterUpdate(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    if (!this.cashRegisterService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const registerId = asText(args.registerId);
    const before = (await this.cashRegisterService.findById(
      userId,
      registerId,
    )) as unknown as Record<string, unknown>;
    const patch = this.suppliedPatch(args, ['name', 'location', 'isActive']);
    await this.cashRegisterService.update(userId, registerId, patch as never);
    const verifiedAt = new Date().toISOString();
    const after = (await this.cashRegisterService.findById(
      userId,
      registerId,
    )) as unknown as Record<string, unknown>;
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('cash_register_update'),
        targetType: 'assistant',
        targetId: registerId,
        before: { name: before.name, isActive: before.isActive },
        after: { name: after.name, isActive: after.isActive },
      },
    ];
    const mismatch =
      ('name' in patch && asText(after.name) !== asText(patch.name)) ||
      ('isActive' in patch && after.isActive !== patch.isActive);
    if (mismatch) return this.proofFailedWrite(audits, verifiedAt);
    return this.executed(audits, verifiedAt, { registerId }, { registerId });
  }

  private async applyShiftStart(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    if (!this.shiftService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const registerId = asText(args.registerId);
    const existing = await this.shiftService.getOpenOwnerShift(userId);
    if (existing.shift) {
      throw new BadRequestException('assistant.shift_already_open');
    }
    const opened = (await this.shiftService.clockIn(
      userId,
      null,
      registerId,
      typeof args.openingCash === 'number' ? args.openingCash : undefined,
    )) as unknown as Record<string, unknown>;
    const shift = (opened.shift ?? opened) as Record<string, unknown>;
    const shiftId = asId(shift._id) || asId(shift.id);
    const verifiedAt = new Date().toISOString();
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('shift_start'),
        targetType: 'assistant',
        targetId: shiftId,
        after: {
          cashRegisterId: registerId,
          openingCash: args.openingCash ?? 0,
        },
      },
    ];
    const reread = await this.shiftService.getOpenOwnerShift(userId);
    const rereadShift = reread.shift as Record<string, unknown> | null;
    const verifiedId = rereadShift
      ? asId(rereadShift._id) || asId(rereadShift.id)
      : '';
    if (!shiftId || verifiedId !== shiftId) {
      return this.proofFailedWrite(audits, verifiedAt);
    }
    return this.executed(audits, verifiedAt, {}, { shiftId });
  }

  private async applyShiftEnd(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    if (!this.shiftService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const open = await this.shiftService.getOpenOwnerShift(userId);
    const shift = open.shift as Record<string, unknown> | null;
    if (!shift) {
      throw new BadRequestException('assistant.proposal_stale');
    }
    const liveExpected = asNumber(shift.expectedCash);
    if (liveExpected !== asNumber(args.expectedCash)) {
      // Cash moved between preview and confirm: fresh preview, fresh consent.
      throw new BadRequestException('assistant.proposal_stale');
    }
    const shiftId = asId(shift._id) || asId(shift.id);
    const closed = (await this.shiftService.clockOut(
      userId,
      shiftId,
      null,
      asNumber(args.closingCash),
      args.notes != null ? asText(args.notes) : undefined,
    )) as unknown as Record<string, unknown>;
    const closedShift = (closed.shift ?? closed) as Record<string, unknown>;
    const verifiedAt = new Date().toISOString();
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('shift_end'),
        targetType: 'assistant',
        targetId: shiftId,
        before: { expectedCash: liveExpected, status: 'open' },
        after: {
          closingCash: closedShift.closingCash ?? args.closingCash,
          discrepancy: closedShift.discrepancy,
          status: closedShift.status ?? 'closed',
        },
      },
    ];
    if (closedShift.status !== undefined && closedShift.status !== 'closed') {
      return this.proofFailedWrite(audits, verifiedAt);
    }
    const reread = await this.shiftService.getShift(userId, shiftId);
    const rereadShift = (reread.shift ?? reread) as Record<string, unknown>;
    if (asText(rereadShift.status) !== 'closed') {
      return this.proofFailedWrite(audits, verifiedAt);
    }
    return this.executed(audits, verifiedAt, { shiftId }, { shiftId });
  }

  private async applyExpenseCreate(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    if (!this.expenseService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const created = (await this.expenseService.create(userId, {
      category: asText(args.category),
      amount: asNumber(args.amount),
      date: asText(args.date),
      ...(args.note != null ? { note: asText(args.note) } : {}),
    } as never)) as unknown as Record<string, unknown>;
    const expenseId = asId(created._id) || asId(created.id);
    const verifiedAt = new Date().toISOString();
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('expense_create'),
        targetType: 'expense',
        targetId: expenseId,
        after: { category: args.category, amount: args.amount },
      },
    ];
    let verified = false;
    if (expenseId) {
      try {
        const reread = (await this.expenseService.getById(
          userId,
          expenseId,
        )) as unknown as Record<string, unknown>;
        verified =
          asNumber(reread.amount) === asNumber(args.amount) &&
          asText(reread.category) === asText(args.category);
      } catch {
        verified = false;
      }
    }
    if (!verified) return this.proofFailedWrite(audits, verifiedAt);
    return this.executed(audits, verifiedAt, {}, { expenseId });
  }

  private async applyExpenseUpdate(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    if (!this.expenseService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const expenseId = asText(args.expenseId);
    const before = (await this.expenseService.getById(
      userId,
      expenseId,
    )) as unknown as Record<string, unknown>;
    const patch = this.suppliedPatch(args, [
      'category',
      'amount',
      'date',
      'note',
    ]);
    await this.expenseService.update(userId, {
      id: expenseId,
      ...patch,
    } as never);
    const verifiedAt = new Date().toISOString();
    const after = (await this.expenseService.getById(
      userId,
      expenseId,
    )) as unknown as Record<string, unknown>;
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('expense_update'),
        targetType: 'expense',
        targetId: expenseId,
        before: { amount: before.amount, category: before.category },
        after: { amount: after.amount, category: after.category },
      },
    ];
    const mismatch =
      ('amount' in patch &&
        asNumber(after.amount) !== asNumber(patch.amount)) ||
      ('category' in patch &&
        asText(after.category) !== asText(patch.category));
    if (mismatch) return this.proofFailedWrite(audits, verifiedAt);
    return this.executed(audits, verifiedAt, { expenseId }, { expenseId });
  }

  private async applyComplaintReply(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    if (!this.complaintService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const complaintId = asText(args.complaintId);
    const before = (await this.complaintService.getComplaintDetail(
      userId,
      complaintId,
    )) as unknown as Record<string, unknown>;
    await this.complaintService.updateComplaint(userId, {
      complaintId,
      reply: asText(args.reply),
      ...(args.status != null ? { status: asText(args.status) } : {}),
    } as never);
    const verifiedAt = new Date().toISOString();
    const after = (await this.complaintService.getComplaintDetail(
      userId,
      complaintId,
    )) as unknown as Record<string, unknown>;
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('complaint_reply'),
        targetType: 'assistant',
        targetId: complaintId,
        before: { status: before.status },
        after: {
          status: after.status,
          reply: asText(args.reply).slice(0, 200),
        },
      },
    ];
    if (asText(after.reply) !== asText(args.reply).trim()) {
      return this.proofFailedWrite(audits, verifiedAt);
    }
    return this.executed(audits, verifiedAt, { complaintId }, { complaintId });
  }

  private async applyRatingVisibility(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    if (!this.ratingsService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const ratingId = asText(args.ratingId);
    const itemId = asText(args.itemId);
    const visible = args.visible === true;
    await this.ratingsService.updateRating(userId, {
      id: ratingId,
      visible,
    } as never);
    const verifiedAt = new Date().toISOString();
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('rating_visibility'),
        targetType: 'item',
        targetId: itemId,
        after: { ratingId, visible },
      },
    ];
    let verified = false;
    if (itemId) {
      const aggregate = await this.ratingsService.listOwnerRatings(
        userId,
        itemId,
        {
          pageNumber: 1,
          pageSize: 100,
        },
      );
      const found = (
        (aggregate?.items ?? []) as unknown as Record<string, unknown>[]
      ).find((row) => asId(row.id) === ratingId);
      verified = found !== undefined && found.visible === visible;
    }
    if (!verified) return this.proofFailedWrite(audits, verifiedAt);
    return this.executed(audits, verifiedAt, {}, { ratingId, visible });
  }

  private async applyEmployeeAssign(
    userId: string,
    args: Record<string, unknown>,
    requestId?: string,
  ): Promise<WriteResult> {
    if (!this.employeeService)
      throw new BadRequestException('assistant.invalid_tool_args');
    const employeeId = asText(args.employeeId);
    const beforeDetail = await this.employeeService.get(userId, employeeId);
    const before = (beforeDetail.employee ?? beforeDetail) as unknown as Record<
      string,
      unknown
    >;
    const registerIds = Array.isArray(args.registerIds)
      ? (args.registerIds as string[])
      : [];
    await this.employeeService.update(
      userId,
      employeeId,
      { cashRegisterIds: registerIds } as never,
      requestId,
    );
    const verifiedAt = new Date().toISOString();
    const afterDetail = await this.employeeService.get(userId, employeeId);
    const after = (afterDetail.employee ?? afterDetail) as unknown as Record<
      string,
      unknown
    >;
    const afterIds = new Set(
      (Array.isArray(after.cashRegisters) ? after.cashRegisters : []).map(
        (link) =>
          typeof link === 'string'
            ? link
            : asText((link as Record<string, unknown>)?.cashRegisterId) ||
              asId((link as Record<string, unknown>)?.id),
      ),
    );
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('employee_register_assign'),
        targetType: 'employee',
        targetId: employeeId,
        before: { cashRegisters: before.cashRegisters },
        after: { cashRegisters: registerIds },
      },
    ];
    const mismatch =
      afterIds.size !== new Set(registerIds).size ||
      registerIds.some((id) => !afterIds.has(id));
    if (mismatch) return this.proofFailedWrite(audits, verifiedAt);
    return this.executed(audits, verifiedAt, { employeeId }, { employeeId });
  }

  private async applyDebtSettle(
    userId: string,
    args: Record<string, unknown>,
  ): Promise<WriteResult> {
    const orderId = asText(args.orderId);
    const beforeDetail = (await this.orderService.getDebtDetail(
      userId,
      orderId,
    )) as unknown as Record<string, unknown>;
    const beforeDebt = (beforeDetail.debt ?? {}) as Record<string, unknown>;
    const balanceBefore = asNumber(beforeDebt.balance);
    if (balanceBefore !== asNumber(args.expectedBalance)) {
      // §۶.۲: the money changed between preview and confirm — fresh preview.
      throw new BadRequestException('assistant.proposal_stale');
    }
    const amount = asNumber(args.amount);
    const settled = (await this.orderService.settleDebt(
      userId,
      orderId,
      amount,
    )) as unknown as Record<string, unknown>;
    const verifiedAt = new Date().toISOString();
    const audits: WriteAudit[] = [
      {
        action: assistantAuditAction('debt_settle'),
        targetType: 'order',
        targetId: orderId,
        before: { balance: balanceBefore },
        after: { balance: settled.balance, settled: amount },
      },
    ];
    if (asNumber(settled.balance) !== balanceBefore - amount) {
      return this.proofFailedWrite(audits, verifiedAt);
    }
    return this.executed(
      audits,
      verifiedAt,
      { orderId, balance: balanceBefore },
      { orderId, balance: settled.balance },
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
        { limit: 100000 },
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
          if (names.some((name) => name.toLowerCase() === query)) {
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
              if (names.some((name) => name.toLowerCase() === query)) {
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
      { limit: 100000 },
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
