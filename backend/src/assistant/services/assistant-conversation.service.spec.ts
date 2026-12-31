import { BadRequestException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ListConversationsQueryDto } from '../dto/conversation-assistant.dto';
import {
  ASSISTANT_CLAIM_STALE_MS,
  ASSISTANT_MAX_CONVERSATIONS,
  AssistantConversationService,
} from './assistant-conversation.service';

/**
 * Typed matcher helpers. `expect.any`/`expect.objectContaining` are typed
 * `any`, and assigning that into an expected object trips the strict
 * `no-unsafe-assignment` rule. The matcher itself is unchanged; only the
 * static type is `unknown`, which is what the comparison actually accepts.
 */
const anyValue = (type: unknown): unknown => expect.any(type);
const objectContaining = (expected: object): unknown =>
  expect.objectContaining(expected);

const ownerId = randomUUID();
const otherOwnerId = randomUUID();
const conversationId = randomUUID();
const itemId = randomUUID();

const CREATED_AT = new Date('2026-02-14T08:31:05.000Z');

/** One stored turn, as the Prisma row hands it back. */
interface TurnRow {
  role: 'user' | 'assistant';
  text: string;
  createdAt: Date;
  report?: unknown;
  action?: unknown;
  actionStatus?: 'applied' | 'dismissed' | 'executing' | null;
  argsHash?: string | null;
  recipeHash?: string | null;
  riskLevel?: number | null;
  expiresAt?: Date | null;
  clarification?: unknown;
  evidence?: unknown;
  grounding?: unknown;
  truncated?: boolean | null;
  pendingIntent?: unknown;
}

function turn(overrides: Partial<TurnRow> = {}): TurnRow {
  return {
    role: 'user',
    text: 'فروش این هفته چطور بود؟',
    createdAt: CREATED_AT,
    ...overrides,
  };
}

/** A stored conversation row, shaped like the Prisma result. */
function conversationRow(
  overrides: Partial<{
    id: string;
    userId: string;
    title: string;
    memory: unknown;
    messages: TurnRow[];
    createdAt: Date;
    updatedAt: Date;
  }> = {},
) {
  return {
    id: conversationId,
    userId: ownerId,
    title: '',
    memory: null,
    messages: [] as TurnRow[],
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

/** A list row carries a count, never the turns themselves. */
function listRow(
  overrides: { id?: string; title?: string; count?: number } = {},
) {
  return {
    id: conversationId,
    userId: ownerId,
    title: '',
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    _count: { messages: overrides.count ?? 0 },
    ...(overrides.id ? { id: overrides.id } : {}),
    ...(overrides.title ? { title: overrides.title } : {}),
  };
}

/**
 * A real query DTO, so the spec exercises the same `pageNumber` / `pageSize`
 * getters the controller hands to `results.paginated` rather than restating
 * their arithmetic.
 */
function queryWith(page?: number, limit?: number) {
  const dto = new ListConversationsQueryDto();
  if (page !== undefined) dto.page = page;
  if (limit !== undefined) dto.limit = limit;
  return dto;
}

function setup(
  options: {
    row?: ReturnType<typeof conversationRow>;
    rows?: unknown[];
    total?: number;
  } = {},
) {
  const conversation = {
    create: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    deleteMany: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  };
  const turnDelegate = {
    create: jest.fn(),
    updateMany: jest.fn(),
    aggregate: jest.fn(),
    findMany: jest.fn(),
  };
  // The callback form runs against the same delegates: a nested write and the
  // conversation's own `updatedAt` touch are one unit of work.
  const tx = {
    assistantConversation: conversation,
    assistantConversationTurn: turnDelegate,
  };
  const runTransaction = (run: (client: unknown) => Promise<unknown>) =>
    run(tx);
  const prisma = {
    ...tx,
    $transaction: jest.fn(runTransaction),
  };

  const row = options.row ?? conversationRow();

  conversation.create.mockResolvedValue(conversationRow());
  conversation.findFirst.mockResolvedValue(row);
  conversation.findMany.mockResolvedValue(options.rows ?? []);
  conversation.count.mockResolvedValue(options.total ?? 0);
  conversation.deleteMany.mockResolvedValue({ count: 1 });
  conversation.update.mockResolvedValue(row);
  conversation.updateMany.mockResolvedValue({ count: 1 });
  turnDelegate.create.mockResolvedValue({ id: randomUUID() });
  turnDelegate.updateMany.mockResolvedValue({ count: 1 });
  turnDelegate.aggregate.mockResolvedValue({ _max: { sortOrder: null } });
  turnDelegate.findMany.mockResolvedValue([]);

  const service = new AssistantConversationService(prisma as never);
  return { service, prisma, conversation, turnDelegate, row };
}

describe('AssistantConversationService', () => {
  describe('create', () => {
    it('opens a thread with no title and no messages', async () => {
      const t = setup();

      const created = await t.service.create(ownerId);

      expect(t.conversation.create).toHaveBeenCalledWith({
        data: { userId: ownerId, title: '' },
        include: { messages: { orderBy: { sortOrder: 'asc' } } },
      });
      expect(created.messages).toEqual([]);
      expect(created.title).toBe('');
      expect(created.messageCount).toBe(0);
    });

    it('refuses to open a thread once the owner already has the maximum', async () => {
      const t = setup({ total: ASSISTANT_MAX_CONVERSATIONS });

      await expect(t.service.create(ownerId)).rejects.toThrow(
        BadRequestException,
      );
      await expect(t.service.create(ownerId)).rejects.toThrow(
        'assistant.conversation_quota_exceeded',
      );
      expect(t.conversation.create).not.toHaveBeenCalled();
    });
  });

  describe('assertQuota', () => {
    it('counts only this owner conversations', async () => {
      const t = setup({ total: 1 });

      await t.service.assertQuota(ownerId);

      expect(t.conversation.count).toHaveBeenCalledWith({
        where: { userId: ownerId },
      });
    });

    it('lets an owner one thread below the maximum open another', async () => {
      const t = setup({ total: ASSISTANT_MAX_CONVERSATIONS - 1 });

      await expect(t.service.assertQuota(ownerId)).resolves.toBeUndefined();
    });
  });

  describe('list', () => {
    it('returns the owners threads newest first, one page at a time', async () => {
      const t = setup({
        rows: [listRow({ title: 'گفتگوی تازه', count: 4 })],
      });

      const page = await t.service.list(ownerId, queryWith(2, 5));

      expect(t.conversation.findMany).toHaveBeenCalledWith({
        where: { userId: ownerId },
        orderBy: { updatedAt: 'desc' },
        skip: 5,
        take: 5,
        include: { _count: { select: { messages: true } } },
      });
      // The count must run over the same filter, or pagination metadata lies.
      expect(t.conversation.count).toHaveBeenCalledWith({
        where: { userId: ownerId },
      });
      expect(page.items[0].title).toBe('گفتگوی تازه');
      // The list carries no turns: a count is enough for a thread row, and the
      // detail route is what reads them.
      expect(Object.keys(page.items[0])).not.toContain('messages');
    });

    it('counts stored turns in messageCount, not exchanges', async () => {
      const t = setup({ rows: [listRow({ count: 2 })] });

      const page = await t.service.list(ownerId, queryWith());

      expect(page.items[0].messageCount).toBe(2);
    });

    it('serialises timestamps as ISO-8601 strings, never as a Date', async () => {
      const t = setup({ rows: [listRow()] });

      const page = await t.service.list(ownerId, queryWith());

      expect(page.items[0].createdAt).toBe('2026-02-14T08:31:05.000Z');
      expect(page.items[0].updatedAt).toBe('2026-02-14T08:31:05.000Z');
      expect(typeof page.items[0].createdAt).toBe('string');
    });
  });

  describe('findOwned', () => {
    it('reads only this owner rows, in stored turn order', async () => {
      const t = setup();

      await t.service.findOwned(ownerId, conversationId);

      expect(t.conversation.findFirst).toHaveBeenCalledWith({
        where: { id: conversationId, userId: ownerId },
        include: { messages: { orderBy: { sortOrder: 'asc' } } },
      });
    });

    it('returns the turns oldest first with their stored payload', async () => {
      const t = setup({
        row: conversationRow({
          title: 'گفتگو',
          messages: [
            turn(),
            turn({
              role: 'assistant',
              text: 'فروش ۲۵۰٬۰۰۰ تومان بود.',
              report: { title: 'گزارش فروش' },
              action: { tool: 'price_update' },
              actionStatus: 'applied',
            }),
          ],
        }),
      });

      const found = await t.service.findOwned(ownerId, conversationId);

      expect(found.messages.map((row) => row.role)).toEqual([
        'user',
        'assistant',
      ]);
      expect(found.messages[1].report).toEqual({ title: 'گزارش فروش' });
      expect(found.messages[1].action).toEqual({ tool: 'price_update' });
      expect(found.messages[1].actionStatus).toBe('applied');
      expect(found.messages[0].createdAt).toBe('2026-02-14T08:31:05.000Z');
      expect(found.messageCount).toBe(2);
    });

    it('reports another owner conversation as absent rather than forbidden', async () => {
      const t = setup();
      t.conversation.findFirst.mockResolvedValue(null);

      const failure = t.service.findOwned(ownerId, conversationId);

      await expect(failure).rejects.toThrow(NotFoundException);
      await expect(
        t.service.findOwned(otherOwnerId, conversationId),
      ).rejects.toThrow('assistant.conversation_not_found');
    });

    it('treats an id that is not a UUID as an absent conversation', async () => {
      const t = setup();

      await expect(t.service.findOwned(ownerId, 'not-an-id')).rejects.toThrow(
        'assistant.conversation_not_found',
      );
      // A malformed id never reaches the database: casting it would raise a
      // driver error and surface as a 500.
      expect(t.conversation.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('appendTurn', () => {
    it('appends one turn as the next sortOrder and lifts the thread', async () => {
      const stored = turn({ text: 'سلام' });
      const t = setup({
        row: conversationRow({ messages: [turn()] }),
      });
      t.conversation.update.mockResolvedValue(
        conversationRow({ messages: [turn(), stored] }),
      );

      const appended = await t.service.appendTurn(ownerId, conversationId, {
        role: 'user',
        text: 'سلام',
      });

      expect(t.turnDelegate.create).toHaveBeenCalledWith({
        data: {
          conversationId,
          role: 'user',
          text: 'سلام',
          sortOrder: 1,
        },
      });
      expect(t.conversation.update).toHaveBeenCalledWith({
        where: { id: conversationId },
        data: objectContaining({ updatedAt: anyValue(Date) }),
        include: { messages: { orderBy: { sortOrder: 'asc' } } },
      });
      expect(appended.messages).toHaveLength(2);
      expect(appended.messageCount).toBe(2);
    });

    it('titles a still-untitled thread from its first question, cut to 60 chars', async () => {
      const t = setup();

      await t.service.appendTurn(ownerId, conversationId, {
        role: 'user',
        text: '  فروش این هفته را با جزئیات و تفکیک هر روز و هر ساعت برای من توضیح بده  ',
      });

      const data = (
        t.conversation.update.mock.calls[0] as unknown as unknown[]
      )[0] as {
        data: { title?: string };
      };
      expect(data.data.title).toHaveLength(60);
      expect(data.data.title?.startsWith('فروش این هفته')).toBe(true);
    });

    it('never renames a thread the owner already titled', async () => {
      const t = setup({ row: conversationRow({ title: 'گفتگوی من' }) });

      await t.service.appendTurn(ownerId, conversationId, {
        role: 'assistant',
        text: 'خوب بود.',
      });

      const data = (
        t.conversation.update.mock.calls[0] as unknown as unknown[]
      )[0] as {
        data: { title?: string };
      };
      expect(data.data.title).toBeUndefined();
    });

    it('stores report and action verbatim, never re-typed', async () => {
      const report = { title: 'گزارش فروش', metrics: [{ label: 'فروش کل' }] };
      const action = { tool: 'price_update', args: { percent: 10 } };
      const t = setup();

      await t.service.appendTurn(ownerId, conversationId, {
        role: 'assistant',
        text: 'پیشنهاد',
        report,
        action,
      });

      const data = (
        t.turnDelegate.create.mock.calls[0] as unknown as unknown[]
      )[0] as {
        data: { report?: unknown; action?: unknown };
      };
      expect(data.data.report).toEqual(report);
      expect(data.data.action).toEqual(action);
    });

    it('stores the proposal binding columns on the turn that carried the card', async () => {
      const t = setup();
      const expiresAt = new Date('2026-12-08T10:05:00.000Z');

      await t.service.appendTurn(ownerId, conversationId, {
        role: 'assistant',
        text: 'پیشنهاد',
        action: { actionId: 'a1', tool: 'price_update' },
        argsHash: 'args-digest',
        recipeHash: 'recipe-digest',
        riskLevel: 3,
        expiresAt,
      });

      const data = (
        t.turnDelegate.create.mock.calls[0] as unknown as unknown[]
      )[0] as {
        data: {
          argsHash?: string;
          recipeHash?: string;
          riskLevel?: number;
          expiresAt?: Date;
        };
      };
      expect(data.data.argsHash).toBe('args-digest');
      expect(data.data.recipeHash).toBe('recipe-digest');
      expect(data.data.riskLevel).toBe(3);
      expect(data.data.expiresAt).toBe(expiresAt);
    });

    it('retries once from the maximum position when two appends collide', async () => {
      const conflict = Object.assign(new Error('unique violation'), {
        code: 'P2002',
      });
      const t = setup({ row: conversationRow({ messages: [turn()] }) });
      t.turnDelegate.create
        .mockRejectedValueOnce(conflict)
        .mockResolvedValueOnce({ id: randomUUID() });
      t.turnDelegate.aggregate.mockResolvedValue({
        _max: { sortOrder: 7 },
      });
      t.conversation.update.mockResolvedValue(
        conversationRow({ messages: [turn()] }),
      );

      const appended = await t.service.appendTurn(ownerId, conversationId, {
        role: 'user',
        text: 'سلام',
      });

      expect(t.turnDelegate.aggregate).toHaveBeenCalledWith({
        where: { conversationId },
        _max: { sortOrder: true },
      });
      const calls = t.turnDelegate.create.mock.calls as unknown as {
        data: { sortOrder: number };
      }[][];
      expect(calls[0]?.[0].data.sortOrder).toBe(1);
      expect(calls[1]?.[0].data.sortOrder).toBe(8);
      expect(appended.messages).toHaveLength(1);
    });

    it('does not retry a non-conflict write error', async () => {
      const t = setup();
      t.turnDelegate.create.mockRejectedValueOnce(new Error('database down'));

      await expect(
        t.service.appendTurn(ownerId, conversationId, {
          role: 'user',
          text: 'سلام',
        }),
      ).rejects.toThrow('database down');
      expect(t.turnDelegate.create).toHaveBeenCalledTimes(1);
      expect(t.turnDelegate.aggregate).not.toHaveBeenCalled();
    });

    it('writes nothing onto another owner conversation', async () => {
      const t = setup();
      t.conversation.findFirst.mockResolvedValue(null);

      await expect(
        t.service.appendTurn(ownerId, conversationId, {
          role: 'user',
          text: 'سلام',
        }),
      ).rejects.toThrow('assistant.conversation_not_found');
      expect(t.turnDelegate.create).not.toHaveBeenCalled();
      expect(t.conversation.update).not.toHaveBeenCalled();
    });
  });

  describe('findProposalBinding', () => {
    const actionId = randomUUID();
    const expiresAt = new Date('2026-12-08T10:05:00.000Z');

    function storedProposal(overrides: Partial<TurnRow> = {}): TurnRow {
      return turn({
        role: 'assistant',
        text: 'پیشنهاد تغییر قیمت',
        action: { actionId, tool: 'price_update', args: { percent: 10 } },
        argsHash: 'args-digest',
        recipeHash: null,
        riskLevel: 2,
        expiresAt,
        actionStatus: null,
        ...overrides,
      });
    }

    it('finds the matching turn with its index and binding columns', async () => {
      const t = setup({
        row: conversationRow({
          messages: [turn(), storedProposal(), turn({ text: 'بعد' })],
        }),
      });

      const binding = await t.service.findProposalBinding(
        ownerId,
        conversationId,
        actionId,
        'price_update',
      );

      expect(t.conversation.findFirst).toHaveBeenCalledWith({
        where: { id: conversationId, userId: ownerId },
        include: { messages: { orderBy: { sortOrder: 'asc' } } },
      });
      expect(binding).toEqual({
        turnIndex: 1,
        argsHash: 'args-digest',
        recipeHash: null,
        riskLevel: 2,
        expiresAt,
        actionStatus: null,
        action: { actionId, tool: 'price_update', args: { percent: 10 } },
      });
    });

    it('ignores a different actionId or tool', async () => {
      const t = setup({
        row: conversationRow({ messages: [storedProposal()] }),
      });

      await expect(
        t.service.findProposalBinding(
          ownerId,
          conversationId,
          randomUUID(),
          'price_update',
        ),
      ).resolves.toBeNull();
      await expect(
        t.service.findProposalBinding(
          ownerId,
          conversationId,
          actionId,
          'menu_item',
        ),
      ).resolves.toBeNull();
      expect(t.turnDelegate.updateMany).not.toHaveBeenCalled();
    });

    it('reads missing binding columns as null on a legacy turn', async () => {
      const t = setup({
        row: conversationRow({
          messages: [
            turn({
              role: 'assistant',
              action: { actionId, tool: 'price_update' },
            }),
          ],
        }),
      });

      const binding = await t.service.findProposalBinding(
        ownerId,
        conversationId,
        actionId,
        'price_update',
      );

      expect(binding).toMatchObject({
        turnIndex: 0,
        argsHash: null,
        recipeHash: null,
        riskLevel: null,
        expiresAt: null,
        actionStatus: null,
      });
    });

    it('never reads another owner turn, even when the id matches', async () => {
      const t = setup();
      t.conversation.findFirst.mockResolvedValue(null);

      await expect(
        t.service.findProposalBinding(
          ownerId,
          conversationId,
          actionId,
          'price_update',
        ),
      ).rejects.toThrow('assistant.conversation_not_found');
    });
  });

  describe('markAction', () => {
    it('sets the decision on exactly one turn, pinning its sortOrder', async () => {
      const t = setup();

      await t.service.markAction(ownerId, conversationId, 2, 'applied');

      expect(t.turnDelegate.updateMany).toHaveBeenCalledWith({
        where: { conversationId, sortOrder: 2 },
        data: { actionStatus: 'applied' },
      });
    });

    it('leaves an unknown turn index unwritten', async () => {
      const t = setup();
      t.turnDelegate.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        t.service.markAction(ownerId, conversationId, 99, 'applied'),
      ).resolves.toBeUndefined();

      // The filter names the index, so no row matches and nothing is written —
      // the query is the whole guarantee.
      expect(t.turnDelegate.updateMany).toHaveBeenCalledWith({
        where: { conversationId, sortOrder: 99 },
        data: { actionStatus: 'applied' },
      });
    });

    it('refuses to mark anything on another owner conversation', async () => {
      const t = setup();
      t.conversation.findFirst.mockResolvedValue(null);

      await expect(
        t.service.markAction(ownerId, conversationId, 0, 'applied'),
      ).rejects.toThrow('assistant.conversation_not_found');
      expect(t.turnDelegate.updateMany).not.toHaveBeenCalled();
    });

    it('ignores an index that is not a stored turn position', async () => {
      const t = setup();

      await t.service.markAction(ownerId, conversationId, -1, 'applied');

      expect(t.turnDelegate.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('claimAction', () => {
    it('claims exactly one pending turn and reports the win', async () => {
      const t = setup();
      t.turnDelegate.updateMany.mockResolvedValue({ count: 1 });

      await expect(
        t.service.claimAction(ownerId, conversationId, 2),
      ).resolves.toBe(true);

      // The `actionStatus: null` filter is the atomic gate: only one of two
      // concurrent confirmations can match the pending row. The claim is
      // `executing`, never `applied`: the write has not run yet.
      expect(t.turnDelegate.updateMany).toHaveBeenCalledWith({
        where: { conversationId, sortOrder: 2, actionStatus: null },
        data: { actionStatus: 'executing', claimedAt: anyValue(Date) },
      });
    });

    it('reports the loss when the turn was already claimed', async () => {
      const t = setup();
      t.turnDelegate.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        t.service.claimAction(ownerId, conversationId, 2),
      ).resolves.toBe(false);
      expect(t.turnDelegate.updateMany).toHaveBeenCalledTimes(1);
    });

    it('refuses to claim anything on another owner conversation', async () => {
      const t = setup();
      t.conversation.findFirst.mockResolvedValue(null);

      await expect(
        t.service.claimAction(ownerId, conversationId, 0),
      ).rejects.toThrow('assistant.conversation_not_found');
      expect(t.turnDelegate.updateMany).not.toHaveBeenCalled();
    });

    it('treats an index that is not a stored turn position as unclaimed', async () => {
      const t = setup();

      await expect(
        t.service.claimAction(ownerId, conversationId, -1),
      ).resolves.toBe(false);
      expect(t.turnDelegate.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('releaseAction', () => {
    it('returns an executing turn to pending after a failed write', async () => {
      const t = setup();

      await t.service.releaseAction(ownerId, conversationId, 2);

      // Only an in-flight claim is released. The filter never matches an
      // applied turn, so a committed write cannot be retried into a second one.
      expect(t.turnDelegate.updateMany).toHaveBeenCalledWith({
        where: { conversationId, sortOrder: 2, actionStatus: 'executing' },
        data: { actionStatus: null, claimedAt: null },
      });
    });

    it('refuses to release anything on another owner conversation', async () => {
      const t = setup();
      t.conversation.findFirst.mockResolvedValue(null);

      await expect(
        t.service.releaseAction(ownerId, conversationId, 0),
      ).rejects.toThrow('assistant.conversation_not_found');
      expect(t.turnDelegate.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('commitAction', () => {
    it('marks the claimed proposal applied with the write, clearing the claim', async () => {
      const t = setup();

      await t.service.commitAction(ownerId, conversationId, 2);

      expect(t.turnDelegate.updateMany).toHaveBeenCalledWith({
        where: { conversationId, sortOrder: 2, actionStatus: 'executing' },
        data: { actionStatus: 'applied', claimedAt: null },
      });
    });

    it('refuses to commit on another owner conversation', async () => {
      const t = setup();
      t.conversation.findFirst.mockResolvedValue(null);

      await expect(
        t.service.commitAction(ownerId, conversationId, 0),
      ).rejects.toThrow('assistant.conversation_not_found');
      expect(t.turnDelegate.updateMany).not.toHaveBeenCalled();
    });

    it('ignores an index that is not a stored turn position', async () => {
      const t = setup();

      await expect(
        t.service.commitAction(ownerId, conversationId, -1),
      ).resolves.toBeUndefined();
      expect(t.turnDelegate.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('recoverStaleClaims', () => {
    it('releases only claims older than the stale window on startup', async () => {
      const t = setup();
      const before = Date.now();

      await t.service.onModuleInit();

      const after = Date.now();
      expect(t.turnDelegate.updateMany).toHaveBeenCalledTimes(1);
      const [query] = t.turnDelegate.updateMany.mock.calls[0] as unknown as [
        {
          where: { actionStatus: string; claimedAt: { lt: Date } };
          data: { actionStatus: string | null; claimedAt: Date | null };
        },
      ];
      const cutoff = query.where.claimedAt.lt.getTime();
      expect(query.where.actionStatus).toBe('executing');
      expect(cutoff).toBeGreaterThanOrEqual(before - ASSISTANT_CLAIM_STALE_MS);
      expect(cutoff).toBeLessThanOrEqual(after - ASSISTANT_CLAIM_STALE_MS);
      expect(query.data).toEqual({ actionStatus: null, claimedAt: null });
    });
  });

  describe('remove', () => {
    it('deletes the owners own thread', async () => {
      const t = setup();

      const removed = await t.service.remove(ownerId, conversationId);

      expect(t.conversation.deleteMany).toHaveBeenCalledWith({
        where: { id: conversationId, userId: ownerId },
      });
      expect(removed).toEqual({ deleted: true });
    });

    it('reports another owner conversation as absent and deletes nothing', async () => {
      const t = setup();
      t.conversation.findFirst.mockResolvedValue(null);

      await expect(
        t.service.remove(otherOwnerId, conversationId),
      ).rejects.toThrow('assistant.conversation_not_found');
      expect(t.conversation.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('ensure', () => {
    it('opens a new thread when the request named none', async () => {
      const t = setup();

      const ensured = await t.service.ensure(ownerId, undefined);

      expect(t.conversation.create).toHaveBeenCalledTimes(1);
      expect(t.conversation.findFirst).not.toHaveBeenCalled();
      expect(ensured.id).toBe(conversationId);
    });

    it('refreshes the named thread without opening a second one', async () => {
      const t = setup();

      const ensured = await t.service.ensure(ownerId, conversationId);

      expect(t.conversation.create).not.toHaveBeenCalled();
      expect(ensured.id).toBe(conversationId);
    });

    it('refuses another owner thread rather than starting a fresh one', async () => {
      const t = setup();
      t.conversation.findFirst.mockResolvedValue(null);

      const failure = t.service.ensure(ownerId, conversationId);

      await expect(failure).rejects.toThrow('assistant.conversation_not_found');
      // Silently opening a new thread would drop the owner's question into a
      // thread they never see.
      expect(t.conversation.create).not.toHaveBeenCalled();
    });
  });

  describe('readMemory', () => {
    const stored = {
      turns: 3,
      lastIntent: 'recipe_lookup',
      entities: [{ kind: 'item', id: itemId, label: 'لاته' }],
      numbers: [{ label: 'هزینه', value: '۱۲۰٬۰۰۰' }],
      truncated: false,
    };

    it('reads the stored memory of this owner thread only', async () => {
      const t = setup({ row: conversationRow({ memory: stored }) });

      const memory = await t.service.readMemory(ownerId, conversationId);

      expect(t.conversation.findFirst).toHaveBeenCalledWith({
        where: { id: conversationId, userId: ownerId },
        select: { memory: true },
      });
      expect(memory).toEqual(stored);
    });

    it('reads a thread from before the memory column as empty', async () => {
      const t = setup();

      const memory = await t.service.readMemory(ownerId, conversationId);

      expect(memory.entities).toEqual([]);
      expect(memory.turns).toBe(0);
    });

    it('reports another owner thread as absent instead of returning empty memory', async () => {
      const t = setup();
      t.conversation.findFirst.mockResolvedValue(null);

      await expect(
        t.service.readMemory(otherOwnerId, conversationId),
      ).rejects.toThrow('assistant.conversation_not_found');
      expect(t.conversation.updateMany).not.toHaveBeenCalled();
    });

    it('never serves one thread memory for another thread id', async () => {
      const otherId = randomUUID();
      const t = setup();
      t.conversation.findFirst.mockImplementation(
        (query: { where: { id: string } }) =>
          Promise.resolve(
            query.where.id === conversationId
              ? conversationRow({ memory: stored })
              : null,
          ),
      );

      const own = await t.service.readMemory(ownerId, conversationId);

      await expect(t.service.readMemory(ownerId, otherId)).rejects.toThrow(
        'assistant.conversation_not_found',
      );
      // The foreign id gets nothing back and the read writes nothing at all.
      expect(own.entities[0].label).toBe('لاته');
      expect(t.conversation.updateMany).not.toHaveBeenCalled();
    });

    it('treats a malformed id as absent without querying', async () => {
      const t = setup();

      await expect(t.service.readMemory(ownerId, 'not-an-id')).rejects.toThrow(
        'assistant.conversation_not_found',
      );
      expect(t.conversation.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('recordMemory', () => {
    it('merges one turn into the stored memory and writes it on this owner thread', async () => {
      const t = setup({
        row: conversationRow({
          memory: { turns: 1, entities: [], numbers: [], truncated: false },
        }),
      });

      const memory = await t.service.recordMemory(ownerId, conversationId, {
        lastIntent: 'price_update',
        entities: [{ kind: 'item', id: itemId, label: 'لاته' }],
        numbers: [{ label: 'فروش', value: '۲۵۰٬۰۰۰' }],
      });

      expect(t.conversation.updateMany).toHaveBeenCalledWith({
        where: { id: conversationId, userId: ownerId },
        data: {
          memory: objectContaining({
            turns: 2,
            lastIntent: 'price_update',
            entities: [{ kind: 'item', id: itemId, label: 'لاته' }],
          }),
        },
      });
      expect(memory.turns).toBe(2);
    });

    it('writes nothing onto another owner thread', async () => {
      const t = setup();
      t.conversation.findFirst.mockResolvedValue(null);

      await expect(
        t.service.recordMemory(ownerId, conversationId, {
          lastIntent: 'price_update',
        }),
      ).rejects.toThrow('assistant.conversation_not_found');
      expect(t.conversation.updateMany).not.toHaveBeenCalled();
    });

    it('reports a thread deleted between the read and the write', async () => {
      const t = setup();
      t.conversation.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        t.service.recordMemory(ownerId, conversationId, {
          lastIntent: 'price_update',
        }),
      ).rejects.toThrow('assistant.conversation_not_found');
      // The write itself carries the ownership predicate: a row that vanished
      // matches nothing instead of writing to a neighbouring conversation.
      expect(t.conversation.updateMany).toHaveBeenCalledWith(
        objectContaining({
          where: { id: conversationId, userId: ownerId },
        }),
      );
    });
  });

  describe('clarification persistence (سند §۵)', () => {
    const clarificationId = randomUUID();
    const clarification = {
      id: clarificationId,
      question: 'کدام چای؟',
      options: [{ id: itemId, label: 'چای' }],
      expiresAt: '2026-12-27T10:00:00.000Z',
    };
    const pendingIntent = {
      tool: 'stock_adjust',
      args: { itemName: 'چای', delta: -2, unit: 'kg' },
      arg: 'itemId',
    };

    it('exposes the clarification card on reload but never the pending intent', async () => {
      const t = setup({
        row: conversationRow({
          messages: [
            turn({
              role: 'assistant',
              clarification,
              evidence: [{ id: 'e1', kind: 'tool' }],
              grounding: { status: 'verified' },
              truncated: true,
              pendingIntent,
            }),
          ],
        }),
      });

      const found = await t.service.findOwned(ownerId, conversationId);

      expect(found.messages[0].clarification).toEqual(clarification);
      expect(found.messages[0].evidence).toEqual([{ id: 'e1', kind: 'tool' }]);
      expect(found.messages[0].truncated).toBe(true);
      expect(found.messages[0]).not.toHaveProperty('pendingIntent');
    });

    it('finds the stored clarification with its resume payload', async () => {
      const t = setup({
        row: conversationRow({
          messages: [turn({ role: 'assistant', clarification, pendingIntent })],
        }),
      });

      await expect(
        t.service.findClarification(ownerId, conversationId, clarificationId),
      ).resolves.toEqual({
        clarification,
        pendingIntent,
      });
      await expect(
        t.service.findClarification(ownerId, conversationId, randomUUID()),
      ).resolves.toBeNull();
    });

    it('writes the grounded fields and telemetry onto the turn row', async () => {
      const t = setup();
      await t.service.appendTurn(ownerId, conversationId, {
        role: 'assistant',
        text: 'کدام چای؟',
        clarification,
        evidence: [{ id: 'e1' }],
        grounding: { status: 'partial' },
        pendingIntent,
        requestId: 'req-1',
        modelName: 'gapgpt-agent',
        toolName: 'stock_adjust',
        promptTokens: 12,
        completionTokens: 5,
        latencyMs: 240,
      });

      expect(t.turnDelegate.create).toHaveBeenCalledWith(
        objectContaining({
          data: objectContaining({
            clarification,
            pendingIntent,
            requestId: 'req-1',
            toolName: 'stock_adjust',
            promptTokens: 12,
            latencyMs: 240,
          }),
        }),
      );
    });
  });

  describe('metrics (سند §۷)', () => {
    it('aggregates turns, tokens, latency and grounding failures', async () => {
      const t = setup();
      t.prisma.assistantConversationTurn.findMany = jest
        .fn()
        .mockResolvedValue([
          {
            toolName: 'sales_report',
            promptTokens: 10,
            completionTokens: 4,
            latencyMs: 100,
            grounding: { numericCheck: 'passed' },
            truncated: false,
          },
          {
            toolName: 'sales_report',
            promptTokens: 20,
            completionTokens: 6,
            latencyMs: 300,
            grounding: { numericCheck: 'failed' },
            truncated: true,
          },
        ]);

      const result = await t.service.metrics(7);

      expect(result.turns).toBe(2);
      expect(result.promptTokens).toBe(30);
      expect(result.avgLatencyMs).toBe(200);
      expect(result.groundingFailed).toBe(1);
      expect(result.truncatedTurns).toBe(1);
      expect(result.byTool).toEqual([{ tool: 'sales_report', turns: 2 }]);
    });
  });
});
