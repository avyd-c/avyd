import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { toUuidOrNull } from '../../common/utils/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import {
  type AssistantMemory,
  type AssistantMemoryUpdate,
  mergeMemory,
  readMemoryValue,
} from '../memory/assistant-memory';
import {
  ListConversationsQueryDto,
  type AssistantActionStatus,
  type AssistantConversationResponse,
  type AssistantConversationSummaryResponse,
  type AssistantRole,
  type AssistantTurnResponse,
  type DeleteAssistantConversationResponse,
} from '../dto/conversation-assistant.dto';

/**
 * Threads one owner may keep.
 *
 * A thread is a handful of rows and the assistant never reads them all at
 * once, so the bound exists to stop an unattended client from growing the
 * table without limit — not to ration the owner. Fifty is several weeks of
 * questions for one restaurant.
 */
export const ASSISTANT_MAX_CONVERSATIONS = 50;

/**
 * How much of the first question becomes the thread title.
 *
 * Sixty characters is roughly one line of the thread list on a phone and one
 * full sentence of a normal question, which is what the owner recognises.
 */
const TITLE_MAX_LENGTH = 60;

/**
 * How long an `executing` claim may live before startup treats it as orphaned.
 *
 * Fifteen minutes is far beyond any single write this assistant performs, so a
 * live request is never released underneath a restart of another instance. A
 * claim from a crashed process is back to pending on the next boot.
 */
export const ASSISTANT_CLAIM_STALE_MS = 15 * 60 * 1000;

/**
 * A unique-index collision on `(conversationId, sortOrder)`.
 *
 * Two appends can read the same thread length before either writes. The index
 * added in W0-12 turns that race into one clean `P2002` instead of two rows
 * claiming the same position; only that conflict is retried here, anything
 * else still propagates.
 */
function isTurnOrderConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  return (error as { code?: unknown }).code === 'P2002';
}

/**
 * Every conversation read carries its turns in stored order.
 *
 * `sortOrder` is the column that replaced the position of the old embedded
 * array: a child table has no inherent order, and the next `/message` call
 * replays the turns oldest-first.
 */
const TURN_INCLUDE = {
  messages: { orderBy: { sortOrder: 'asc' } },
} as const;

/** One turn as a caller hands it in, before it is stored. */
export interface AssistantTurnInput {
  role: AssistantRole;
  text: string;
  report?: Record<string, unknown>;
  action?: Record<string, unknown>;
  /** Proposal binding (W0-03): written only on the turn that carried a draft. */
  argsHash?: string;
  recipeHash?: string;
  riskLevel?: number;
  expiresAt?: Date;
  /** Grounded-answer persistence (سند §۵): shown exactly as rendered. */
  clarification?: Record<string, unknown>;
  evidence?: unknown[];
  grounding?: Record<string, unknown>;
  truncated?: boolean;
  /** Internal resume payload; never mapped onto the wire. */
  pendingIntent?: Record<string, unknown>;
  /** Per-turn telemetry (سند §۷). */
  requestId?: string;
  modelName?: string;
  toolName?: string;
  promptTokens?: number;
  completionTokens?: number;
  latencyMs?: number;
}

/** One stored turn, as far as the response mapper reads it. */
interface StoredTurn {
  role: AssistantRole;
  text: string;
  createdAt: Date;
  report: Prisma.JsonValue;
  action: Prisma.JsonValue;
  actionStatus: AssistantActionStatus | null;
  argsHash?: string | null;
  recipeHash?: string | null;
  riskLevel?: number | null;
  expiresAt?: Date | null;
  clarification?: Prisma.JsonValue;
  evidence?: Prisma.JsonValue;
  grounding?: Prisma.JsonValue;
  truncated?: boolean | null;
  pendingIntent?: Prisma.JsonValue;
}

/** The stored half of a proposal, used to check a confirmation before claiming it. */
export interface AssistantProposalBinding {
  turnIndex: number;
  argsHash: string | null;
  recipeHash: string | null;
  riskLevel: number | null;
  expiresAt: Date | null;
  actionStatus: AssistantActionStatus | null;
  action: Record<string, unknown>;
}

/**
 * A stored conversation plus whatever the read attached to it.
 *
 * A list row carries `_count` instead of the turns; a detail read carries the
 * turns and no count. The mapper reads whichever one is there, so the list
 * never loads a thread's whole history to print "n messages".
 */
interface StoredConversation {
  id: string;
  title: string;
  createdAt: Date;
  updatedAt: Date;
  /** #265: opaque, bounded memory; absent on a thread from before the column. */
  memory?: Prisma.JsonValue;
  messages?: StoredTurn[];
  _count?: { messages: number };
}

/**
 * Stored assistant threads.
 *
 * Ownership is a query condition, never a comparison in the caller: every read
 * and every write filters on `{ id, userId }`, so a conversation belonging to
 * somebody else is reported as absent and a foreign id is never even looked at.
 * The controller forwards `userId` and nothing else.
 */
@Injectable()
export class AssistantConversationService {
  constructor(private readonly prisma: PrismaService) {}

  // -------------------------------------------------------------------- writes

  /** A fresh, empty thread. Bound-checked: see {@link assertQuota}. */
  async create(userId: string): Promise<AssistantConversationResponse> {
    await this.assertQuota(userId);
    const row = await this.prisma.assistantConversation.create({
      data: { userId, title: '' },
      include: TURN_INCLUDE,
    });
    return this.toResponse(row);
  }

  /**
   * One appended turn, on a thread this owner owns.
   *
   * The conversation is read first anyway — a turn must not be pushed onto a
   * conversation that is not the owner's — and the write is one transaction:
   * the turn row and the conversation's `updatedAt` land together, so the
   * thread always lifts to the top of the owner's list exactly when a turn
   * exists. `updatedAt` is set explicitly because that lift is what the write
   * means; it is not an incidental column refresh.
   */
  async appendTurn(
    userId: string,
    conversationId: string,
    turn: AssistantTurnInput,
  ): Promise<AssistantConversationResponse> {
    const conversation = await this.ownedConversation(userId, conversationId);
    // A thread is named after its first question, once, and never renamed: a
    // later turn saying «تشکر» must not become the title of a thread about
    // last week's sales.
    const title =
      turn.role === 'user' && !conversation.title
        ? turn.text.trim().slice(0, TITLE_MAX_LENGTH)
        : '';

    try {
      const updated = await this.prisma.$transaction((tx) =>
        this.insertTurn(
          tx,
          conversation.id,
          title,
          turn,
          conversation.messages.length,
        ),
      );
      return this.toResponse(updated);
    } catch (error) {
      if (!isTurnOrderConflict(error)) throw error;
      // Somebody took this position between our read and our write. Recompute
      // the last used position inside a fresh transaction and try exactly once
      // more; a second collision is a real failure, not a loop.
      const updated = await this.prisma.$transaction(async (tx) => {
        const last = await tx.assistantConversationTurn.aggregate({
          where: { conversationId: conversation.id },
          _max: { sortOrder: true },
        });
        return this.insertTurn(
          tx,
          conversation.id,
          title,
          turn,
          (last._max.sortOrder ?? -1) + 1,
        );
      });
      return this.toResponse(updated);
    }
  }

  /** The turn row and the thread's `updatedAt` lift, as one unit of work. */
  private insertTurn(
    tx: Prisma.TransactionClient,
    conversationId: string,
    title: string,
    turn: AssistantTurnInput,
    sortOrder: number,
  ): Promise<StoredConversation> {
    return tx.assistantConversationTurn
      .create({
        data: {
          conversationId,
          role: turn.role,
          text: turn.text,
          // Opaque payloads stay verbatim: a widening of the report or draft
          // shape must reach old threads without rewriting a single row.
          ...(turn.report !== undefined
            ? { report: turn.report as Prisma.InputJsonValue }
            : {}),
          ...(turn.action !== undefined
            ? { action: turn.action as Prisma.InputJsonValue }
            : {}),
          ...(turn.argsHash !== undefined ? { argsHash: turn.argsHash } : {}),
          ...(turn.recipeHash !== undefined
            ? { recipeHash: turn.recipeHash }
            : {}),
          ...(turn.riskLevel !== undefined
            ? { riskLevel: turn.riskLevel }
            : {}),
          ...(turn.expiresAt !== undefined
            ? { expiresAt: turn.expiresAt }
            : {}),
          ...(turn.clarification !== undefined
            ? { clarification: turn.clarification as Prisma.InputJsonValue }
            : {}),
          ...(turn.evidence !== undefined
            ? { evidence: turn.evidence as Prisma.InputJsonValue }
            : {}),
          ...(turn.grounding !== undefined
            ? { grounding: turn.grounding as Prisma.InputJsonValue }
            : {}),
          ...(turn.truncated !== undefined
            ? { truncated: turn.truncated }
            : {}),
          ...(turn.pendingIntent !== undefined
            ? { pendingIntent: turn.pendingIntent as Prisma.InputJsonValue }
            : {}),
          ...(turn.requestId !== undefined
            ? { requestId: turn.requestId }
            : {}),
          ...(turn.modelName !== undefined
            ? { modelName: turn.modelName }
            : {}),
          ...(turn.toolName !== undefined ? { toolName: turn.toolName } : {}),
          ...(turn.promptTokens !== undefined
            ? { promptTokens: turn.promptTokens }
            : {}),
          ...(turn.completionTokens !== undefined
            ? { completionTokens: turn.completionTokens }
            : {}),
          ...(turn.latencyMs !== undefined
            ? { latencyMs: turn.latencyMs }
            : {}),
          // Written last, after the position is chosen by the caller.
          sortOrder,
        },
      })
      .then(() =>
        tx.assistantConversation.update({
          where: { id: conversationId },
          data: {
            ...(title ? { title } : {}),
            updatedAt: new Date(),
          },
          include: TURN_INCLUDE,
        }),
      ) as Promise<StoredConversation>;
  }

  /**
   * The owner's decision on one proposed change.
   *
   * The update pins the turn's position, so an index that is not there
   * matches no row and writes nothing rather than marking a neighbour. An
   * unknown index is not an error: the turn may have been deleted with its
   * thread, and there is nothing left for the owner to be shown.
   */
  async markAction(
    userId: string,
    conversationId: string,
    turnIndex: number,
    status: AssistantActionStatus,
  ): Promise<void> {
    const conversation = await this.ownedConversation(userId, conversationId);
    if (!Number.isInteger(turnIndex) || turnIndex < 0) return;
    await this.prisma.assistantConversationTurn.updateMany({
      where: { conversationId: conversation.id, sortOrder: turnIndex },
      data: { actionStatus: status },
    });
  }

  /**
   * Claim one pending proposal turn for execution.
   *
   * One `updateMany` filtered on `actionStatus: null` is the whole gate: of two
   * concurrent confirmations for the same turn exactly one matches a row, so
   * only one of them goes on to write. `true` means this caller won the claim.
   *
   * The claim is `executing`, NOT `applied`: no write has run yet, so a second
   * caller must never read this as a completed change. `claimedAt` dates the
   * claim for startup recovery of a process that died before settling it.
   */
  async claimAction(
    userId: string,
    conversationId: string,
    turnIndex: number,
  ): Promise<boolean> {
    const conversation = await this.ownedConversation(userId, conversationId);
    if (!Number.isInteger(turnIndex) || turnIndex < 0) return false;
    const { count } = await this.prisma.assistantConversationTurn.updateMany({
      where: {
        conversationId: conversation.id,
        sortOrder: turnIndex,
        actionStatus: null,
      },
      data: { actionStatus: 'executing', claimedAt: new Date() },
    });
    return count === 1;
  }

  /**
   * Settle a claimed proposal after its write committed.
   *
   * Only an `executing` turn can be settled, so a dismissed turn is never
   * overwritten. The claim is cleared: a stale row can no longer be recovered
   * into a pending proposal that would allow the same write a second time.
   */
  async commitAction(
    userId: string,
    conversationId: string,
    turnIndex: number,
  ): Promise<void> {
    const conversation = await this.ownedConversation(userId, conversationId);
    if (!Number.isInteger(turnIndex) || turnIndex < 0) return;
    await this.prisma.assistantConversationTurn.updateMany({
      where: {
        conversationId: conversation.id,
        sortOrder: turnIndex,
        actionStatus: 'executing',
      },
      data: { actionStatus: 'applied', claimedAt: null },
    });
  }

  /**
   * The stored proposal a confirmation names, with its binding columns.
   *
   * Nothing here is exposed on the wire: the conversation response mapper still
   * returns only `action` and `actionStatus`. A missing or foreign thread is a
   * 404 from {@link ownedConversation}; a mismatched id or tool reads as no
   * proposal, which the service turns into `assistant.action_not_found`.
   */
  async findProposalBinding(
    userId: string,
    conversationId: string,
    actionId: string,
    tool: string,
  ): Promise<AssistantProposalBinding | null> {
    const conversation = await this.ownedConversation(userId, conversationId);
    for (const [index, turn] of conversation.messages.entries()) {
      const action = turn.action;
      if (
        typeof action !== 'object' ||
        action === null ||
        Array.isArray(action)
      ) {
        continue;
      }
      const record = action as Record<string, unknown>;
      if (record.actionId !== actionId || record.tool !== tool) continue;
      return {
        turnIndex: index,
        argsHash: turn.argsHash ?? null,
        recipeHash: turn.recipeHash ?? null,
        riskLevel: turn.riskLevel ?? null,
        expiresAt: turn.expiresAt ?? null,
        actionStatus: turn.actionStatus ?? null,
        action: record,
      };
    }
    return null;
  }

  /**
   * Return an executing proposal to pending after the write itself failed.
   *
   * Only an `executing` turn is released: an `applied` write stands and a
   * `dismissed` decision is the owner's, so neither can be overwritten by a
   * failed execution.
   */
  async releaseAction(
    userId: string,
    conversationId: string,
    turnIndex: number,
  ): Promise<void> {
    const conversation = await this.ownedConversation(userId, conversationId);
    if (!Number.isInteger(turnIndex) || turnIndex < 0) return;
    await this.prisma.assistantConversationTurn.updateMany({
      where: {
        conversationId: conversation.id,
        sortOrder: turnIndex,
        actionStatus: 'executing',
      },
      data: { actionStatus: null, claimedAt: null },
    });
  }

  /**
   * Startup recovery: pending again for claims no live process can still own.
   *
   * One bounded `updateMany` over all owners; a fresh claim is left alone. The
   * same filter can be called directly by an operator after a crash.
   */
  async recoverStaleClaims(): Promise<void> {
    await this.prisma.assistantConversationTurn.updateMany({
      where: {
        actionStatus: 'executing',
        claimedAt: { lt: new Date(Date.now() - ASSISTANT_CLAIM_STALE_MS) },
      },
      data: { actionStatus: null, claimedAt: null },
    });
  }

  async onModuleInit(): Promise<void> {
    await this.recoverStaleClaims();
  }

  /** Delete the whole thread. Missing and foreign read the same. */
  async remove(
    userId: string,
    conversationId: string,
  ): Promise<DeleteAssistantConversationResponse> {
    const conversation = await this.ownedConversation(userId, conversationId);
    await this.prisma.assistantConversation.deleteMany({
      where: { id: conversation.id, userId },
    });
    return { deleted: true };
  }

  /**
   * The thread this turn belongs to.
   *
   * No id means "open one", which is what makes `conversationId` optional on
   * both AI routes. A named id that is not this owner's is a 404 and never a
   * silent new thread: quietly opening one would drop the owner's question
   * into a thread they never see.
   */
  async ensure(
    userId: string,
    conversationId?: string,
  ): Promise<AssistantConversationResponse> {
    if (!conversationId) return this.create(userId);
    return this.findOwned(userId, conversationId);
  }

  /** Refuses an owner who already holds the maximum number of threads. */
  async assertQuota(userId: string): Promise<void> {
    const owned = await this.prisma.assistantConversation.count({
      where: { userId },
    });
    if (owned >= ASSISTANT_MAX_CONVERSATIONS) {
      throw new BadRequestException('assistant.conversation_quota_exceeded');
    }
  }

  // ------------------------------------------------------------------- memory

  /**
   * The bounded memory of one thread, or an empty memory for a legacy row.
   *
   * Read by `{ id, userId }`: a thread that is not this owner's is a 404, never
   * an empty answer, because "no memory" and "not your thread" must not look
   * the same to the caller. The select keeps it to the one JSON column.
   */
  async readMemory(
    userId: string,
    conversationId: string,
  ): Promise<AssistantMemory> {
    const ids = this.ownedIds(userId, conversationId);
    const row = await this.prisma.assistantConversation.findFirst({
      where: ids,
      select: { memory: true },
    });
    if (!row) {
      throw new NotFoundException('assistant.conversation_not_found');
    }
    return readMemoryValue(row.memory);
  }

  /**
   * Merge one successful turn into the stored memory and write it back.
   *
   * The merge happens here, not in the caller, so the budget is applied on
   * every write. The update keeps `{ id, userId }` in its own predicate too:
   * even a thread deleted between the read and the write matches no row, and
   * the answer is the same 404 rather than a silent success.
   *
   * The read-merge-write is deliberately unlocked: two turns of one thread
   * recorded at the same moment may lose one merge (last writer wins). That is
   * accepted because memory is bounded, best-effort derived state, not a
   * ledger: the next successful turn re-reads the row, and anything a lost
   * merge dropped is rediscovered from the conversation. A lock would
   * serialise every chat turn to protect a hint.
   */
  async recordMemory(
    userId: string,
    conversationId: string,
    update: AssistantMemoryUpdate,
  ): Promise<AssistantMemory> {
    const ids = this.ownedIds(userId, conversationId);
    const row = await this.prisma.assistantConversation.findFirst({
      where: ids,
      select: { memory: true },
    });
    if (!row) {
      throw new NotFoundException('assistant.conversation_not_found');
    }
    const memory = mergeMemory(readMemoryValue(row.memory), update);
    const { count } = await this.prisma.assistantConversation.updateMany({
      where: ids,
      data: { memory: memory as unknown as Prisma.InputJsonValue },
    });
    if (count === 0) {
      throw new NotFoundException('assistant.conversation_not_found');
    }
    return memory;
  }

  // --------------------------------------------------------------------- reads

  /** One page of the owner's threads, most recently touched first. */
  async list(
    userId: string,
    query: ListConversationsQueryDto,
  ): Promise<{
    items: AssistantConversationSummaryResponse[];
    total: number;
  }> {
    const where: Prisma.AssistantConversationWhereInput = { userId };
    const [rows, total] = await Promise.all([
      this.prisma.assistantConversation.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        skip: (query.pageNumber - 1) * query.pageSize,
        take: query.pageSize,
        // Counted in the database: the list never reads a thread's turns.
        include: { _count: { select: { messages: true } } },
      }),
      this.prisma.assistantConversation.count({ where }),
    ]);
    return { items: rows.map((row) => this.toSummary(row)), total };
  }

  /** One thread with all of its turns, oldest turn first. */
  async findOwned(
    userId: string,
    conversationId: string,
  ): Promise<AssistantConversationResponse> {
    return this.toResponse(
      await this.ownedConversation(userId, conversationId),
    );
  }

  // ------------------------------------------------------------------ private

  /**
   * The stored ids, or the same 404 for malformed and foreign values.
   *
   * A malformed UUID never reaches PostgreSQL (it would raise `22P02` and
   * surface as a 500), and a foreign id is indistinguishable from an absent one
   * on purpose. Every read and write goes through this one rule.
   */
  private ownedIds(
    userId: string,
    conversationId: string,
  ): { id: string; userId: string } {
    const id = toUuidOrNull(conversationId);
    const uid = toUuidOrNull(userId);
    if (!id || !uid) {
      throw new NotFoundException('assistant.conversation_not_found');
    }
    return { id, userId: uid };
  }

  /**
   * The stored thread, or a 404.
   *
   * Both branches throw the same key on purpose: whether a conversation does
   * not exist or belongs to somebody else is exactly the same answer, and a
   * 403 would confirm the id exists.
   */
  private async ownedConversation(
    userId: string,
    conversationId: string,
  ): Promise<StoredConversation & { messages: StoredTurn[] }> {
    const ids = this.ownedIds(userId, conversationId);
    const row = await this.prisma.assistantConversation.findFirst({
      where: ids,
      include: TURN_INCLUDE,
    });
    if (!row) {
      throw new NotFoundException('assistant.conversation_not_found');
    }
    return row;
  }

  /**
   * A timestamp as an ISO-8601 string.
   *
   * The wire speaks strings: a `Date` serialises to one anyway, and epoch
   * millis would make every client convert it back. An unreadable value reads
   * as the epoch rather than as `now`, so a malformed stored row can never look
   * freshly written.
   */
  private iso(value: unknown): string {
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'string' || typeof value === 'number') {
      const parsed = new Date(value);
      if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
    }
    return new Date(0).toISOString();
  }

  private toTurn(turn: StoredTurn): AssistantTurnResponse {
    return {
      role: turn.role,
      text: turn.text,
      createdAt: this.iso(turn.createdAt),
      // Stored JSON is echoed exactly as it was written; `null` means the turn
      // never carried that half, so the key stays absent on the wire.
      ...(turn.report ? { report: turn.report } : {}),
      ...(turn.action ? { action: turn.action } : {}),
      ...(turn.actionStatus ? { actionStatus: turn.actionStatus } : {}),
      // The pending intent is internal resume state and never leaves the server.
      ...(turn.clarification ? { clarification: turn.clarification } : {}),
      ...(turn.evidence ? { evidence: turn.evidence } : {}),
      ...(turn.grounding ? { grounding: turn.grounding } : {}),
      ...(turn.truncated ? { truncated: true } : {}),
    };
  }

  /**
   * The stored clarification a pick names, with its resume payload (سند §۵).
   *
   * Newest match wins: a card id is a UUID, so duplicates cannot occur across
   * turns, but scanning newest-first keeps a replayed thread deterministic.
   * Returns `null` when no turn in THIS owner's thread carries that id — a
   * foreign or invented id reads exactly like an absent one.
   */
  async findClarification(
    userId: string,
    conversationId: string,
    clarificationId: string,
  ): Promise<{
    clarification: Record<string, unknown>;
    pendingIntent: Record<string, unknown> | null;
  } | null> {
    const conversation = await this.ownedConversation(userId, conversationId);
    for (let index = conversation.messages.length - 1; index >= 0; index--) {
      const turn = conversation.messages[index];
      const raw = turn.clarification;
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
        continue;
      }
      const record = raw as Record<string, unknown>;
      if (record.id !== clarificationId) continue;
      const pending =
        typeof turn.pendingIntent === 'object' &&
        turn.pendingIntent !== null &&
        !Array.isArray(turn.pendingIntent)
          ? (turn.pendingIntent as Record<string, unknown>)
          : null;
      return { clarification: record, pendingIntent: pending };
    }
    return null;
  }

  /**
   * Assistant-quality aggregates for the platform admin (سند §۷).
   *
   * Bounded scan of the newest turns across all owners — this is platform
   * telemetry, `@Roles('admin')` only at the controller. `groundingFailed`
   * counts answers whose numeric check failed (a failed suggestion must never
   * be counted as success, §۷). The scan cap is stated in the result.
   */
  async metrics(days = 30): Promise<{
    days: number;
    turns: number;
    scanned: number;
    scanCapped: boolean;
    promptTokens: number;
    completionTokens: number;
    avgLatencyMs: number;
    groundingFailed: number;
    truncatedTurns: number;
    byTool: { tool: string; turns: number }[];
  }> {
    const since = new Date(Date.now() - Math.max(1, days) * 86_400_000);
    const SCAN = 5_000;
    const rows = await this.prisma.assistantConversationTurn.findMany({
      where: { role: 'assistant', createdAt: { gte: since } },
      select: {
        toolName: true,
        promptTokens: true,
        completionTokens: true,
        latencyMs: true,
        grounding: true,
        truncated: true,
      },
      orderBy: { createdAt: 'desc' },
      take: SCAN + 1,
    });
    const scannedRows = rows.slice(0, SCAN);
    const byTool = new Map<string, number>();
    let promptTokens = 0;
    let completionTokens = 0;
    let latencyTotal = 0;
    let groundingFailed = 0;
    let truncatedTurns = 0;
    for (const row of scannedRows) {
      if (row.toolName)
        byTool.set(row.toolName, (byTool.get(row.toolName) ?? 0) + 1);
      promptTokens += row.promptTokens ?? 0;
      completionTokens += row.completionTokens ?? 0;
      latencyTotal += row.latencyMs ?? 0;
      if (row.truncated) truncatedTurns++;
      const grounding = row.grounding;
      if (
        typeof grounding === 'object' &&
        grounding !== null &&
        (grounding as Record<string, unknown>).numericCheck === 'failed'
      ) {
        groundingFailed++;
      }
    }
    return {
      days,
      turns: scannedRows.length,
      scanned: scannedRows.length,
      scanCapped: rows.length > SCAN,
      promptTokens,
      completionTokens,
      avgLatencyMs: scannedRows.length
        ? Math.round(latencyTotal / scannedRows.length)
        : 0,
      groundingFailed,
      truncatedTurns,
      byTool: [...byTool.entries()]
        .map(([tool, turns]) => ({ tool, turns }))
        .sort((a, b) => b.turns - a.turns),
    };
  }

  private toSummary(
    row: StoredConversation,
  ): AssistantConversationSummaryResponse {
    return {
      id: row.id,
      title: row.title ?? '',
      // Stored turns, never exchanges: one question and one answer are two, and
      // a client must not halve the number to print "n messages". A list row
      // carries the database count; a detail row carries the turns themselves.
      messageCount: row._count?.messages ?? row.messages?.length ?? 0,
      createdAt: this.iso(row.createdAt),
      updatedAt: this.iso(row.updatedAt),
    };
  }

  private toResponse(row: StoredConversation): AssistantConversationResponse {
    return {
      ...this.toSummary(row),
      // Oldest turn first — the order the next `/message` call replays them in.
      messages: (row.messages ?? []).map((turn) => this.toTurn(turn)),
    };
  }
}
