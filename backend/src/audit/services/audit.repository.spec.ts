import { randomUUID } from 'crypto';
import { AuditRepository } from './audit.repository';

const actorId = randomUUID();
const targetId = randomUUID();

function setup() {
  const auditLog = {
    create: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
  };
  auditLog.findMany.mockResolvedValue([]);
  auditLog.count.mockResolvedValue(0);

  const prisma = {
    auditLog,
    // Prisma's array form opens one transaction and resolves every operation.
    $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };

  const repository = new AuditRepository(prisma as never);
  return { repository, prisma, auditLog };
}

describe('AuditRepository', () => {
  describe('create', () => {
    it('appends one row with the dotted action preserved verbatim', async () => {
      const ctx = setup();
      const created = { id: randomUUID() };
      ctx.auditLog.create.mockResolvedValue(created);

      const result = await ctx.repository.create({
        actorId,
        action: 'audit.user_updated',
        targetType: 'user',
        targetId,
        details: { name: 'Sara' },
      });

      expect(result).toBe(created);
      expect(ctx.auditLog.create).toHaveBeenCalledWith({
        data: {
          actorId,
          // PostgreSQL has no enum member with a dot, so the column is String
          // and must keep the exact code the admin panel maps to a label.
          action: 'audit.user_updated',
          targetType: 'user',
          targetId,
          details: { name: 'Sara' },
        },
      });
    });

    it('writes the assistant trace columns when the caller supplies them', async () => {
      const ctx = setup();
      const conversationId = randomUUID();
      const requestId = randomUUID();
      ctx.auditLog.create.mockResolvedValue({ id: randomUUID() });

      await ctx.repository.create({
        actorId,
        action: 'assistant.price_update',
        targetType: 'item',
        targetId,
        source: 'assistant',
        requestId,
        conversationId,
        details: { before: { price: 1000 } },
      });

      expect(ctx.auditLog.create).toHaveBeenCalledWith({
        data: {
          actorId,
          action: 'assistant.price_update',
          targetType: 'item',
          targetId,
          source: 'assistant',
          requestId,
          conversationId,
          details: { before: { price: 1000 } },
        },
      });
    });

    it('omits assistant trace columns when the caller supplied none', async () => {
      const ctx = setup();
      ctx.auditLog.create.mockResolvedValue({ id: randomUUID() });

      await ctx.repository.create({
        actorId,
        action: 'audit.user_deleted',
        targetType: 'user',
        targetId,
      });

      const args = (
        ctx.auditLog.create.mock.calls[0] as unknown as unknown[]
      )[0] as { data: Record<string, unknown> };
      expect(args.data).not.toHaveProperty('source');
      expect(args.data).not.toHaveProperty('requestId');
      expect(args.data).not.toHaveProperty('conversationId');
    });

    it('writes the tenant column when the caller supplies an owner', async () => {
      const ctx = setup();
      const ownerId = randomUUID();
      ctx.auditLog.create.mockResolvedValue({ id: randomUUID() });

      await ctx.repository.create({
        actorId,
        ownerId,
        action: 'order.status_changed',
        targetType: 'order',
        targetId,
      });

      const args = (
        ctx.auditLog.create.mock.calls[0] as unknown as unknown[]
      )[0] as { data: Record<string, unknown> };
      expect(args.data.ownerId).toBe(ownerId);
    });

    it('leaves the tenant column NULL for a platform-admin event', async () => {
      const ctx = setup();
      ctx.auditLog.create.mockResolvedValue({ id: randomUUID() });

      await ctx.repository.create({
        actorId,
        action: 'audit.user_deleted',
        targetType: 'user',
        targetId,
      });

      const args = (
        ctx.auditLog.create.mock.calls[0] as unknown as unknown[]
      )[0] as { data: Record<string, unknown> };
      expect(args.data).not.toHaveProperty('ownerId');
    });

    it('omits details when the caller supplied none', async () => {
      const ctx = setup();
      ctx.auditLog.create.mockResolvedValue({ id: randomUUID() });

      await ctx.repository.create({
        actorId,
        action: 'audit.user_deleted',
        targetType: 'user',
        targetId,
      });

      const args = (
        ctx.auditLog.create.mock.calls[0] as unknown as unknown[]
      )[0] as {
        data: Record<string, unknown>;
      };
      expect(args.data).not.toHaveProperty('details');
    });

    it('appends on the caller transaction when one is given', async () => {
      const ctx = setup();
      const txAuditLog = {
        create: jest.fn().mockResolvedValue({ id: randomUUID() }),
      };
      const tx = { auditLog: txAuditLog } as never;

      await ctx.repository.create(
        {
          actorId,
          action: 'order.debt_settled',
          targetType: 'order',
          targetId,
        },
        tx,
      );

      // The audit row joins the write it records, never the base client.
      expect(txAuditLog.create).toHaveBeenCalledTimes(1);
      expect(ctx.auditLog.create).not.toHaveBeenCalled();
    });
  });

  describe('list', () => {
    it('pages newest-first with the requested filters', async () => {
      const ctx = setup();
      const rows = [
        {
          id: randomUUID(),
          actorId,
          action: 'audit.user_deleted',
          targetType: 'user',
          targetId,
          details: null,
          createdAt: new Date('2026-01-01T10:00:00.000Z'),
        },
      ];
      ctx.auditLog.findMany.mockResolvedValue(rows);
      ctx.auditLog.count.mockResolvedValue(1);

      const result = await ctx.repository.list(
        { action: 'audit.user_deleted', actorId },
        10,
        5,
      );

      expect(ctx.auditLog.findMany).toHaveBeenCalledWith({
        where: { action: 'audit.user_deleted', actorId },
        orderBy: { createdAt: 'desc' },
        skip: 10,
        take: 5,
      });
      // The count must use the same filter, or the page metadata lies.
      expect(ctx.auditLog.count).toHaveBeenCalledWith({
        where: { action: 'audit.user_deleted', actorId },
      });
      expect(result.total).toBe(1);
      expect(result.items).toHaveLength(1);
      expect(result.items[0]).toMatchObject({
        id: rows[0].id,
        action: 'audit.user_deleted',
        targetType: 'user',
      });
    });

    it('omits unset filters from the query', async () => {
      const ctx = setup();

      await ctx.repository.list({}, 0, 20);

      expect(ctx.auditLog.findMany).toHaveBeenCalledWith({
        where: {},
        orderBy: { createdAt: 'desc' },
        skip: 0,
        take: 20,
      });
    });

    it('narrows to one tenant when the owner filter is set', async () => {
      const ctx = setup();
      const ownerId = randomUUID();

      await ctx.repository.list({ ownerId }, 0, 20);

      // The tenant scope is part of the where clause, never a post-read check.
      expect(ctx.auditLog.findMany).toHaveBeenCalledWith({
        where: { ownerId },
        orderBy: { createdAt: 'desc' },
        skip: 0,
        take: 20,
      });
      expect(ctx.auditLog.count).toHaveBeenCalledWith({ where: { ownerId } });
    });
  });

  describe('toResponse', () => {
    it('maps a row to the wire shape, passing a plain details object through', () => {
      const ctx = setup();
      const id = randomUUID();

      const response = ctx.repository.toResponse({
        id,
        actorId,
        action: 'audit.plan_updated',
        targetType: 'plan',
        targetId,
        details: { price: 1000 },
        createdAt: new Date('2026-01-01T10:00:00.000Z'),
      });

      expect(response).toEqual({
        id,
        actorId,
        ownerId: null,
        action: 'audit.plan_updated',
        targetType: 'plan',
        targetId,
        details: { price: 1000 },
        createdAt: '2026-01-01T10:00:00.000Z',
      });
    });

    it('nulls a non-object details payload, as the old serializer did', () => {
      const ctx = setup();

      const response = ctx.repository.toResponse({
        id: randomUUID(),
        actorId,
        action: 'audit.user_deleted',
        targetType: 'user',
        targetId,
        details: ['not', 'an', 'object'],
        createdAt: null,
      });

      expect(response.details).toBeNull();
      expect(response.createdAt).toBeNull();
    });
  });

  describe('append-only surface', () => {
    it('exposes no update or delete method', () => {
      const ctx = setup();
      const surface = ctx.repository as unknown as Record<string, unknown>;

      // With no method to call, history cannot be rewritten by this layer.
      expect(surface.update).toBeUndefined();
      expect(surface.updateById).toBeUndefined();
      expect(surface.delete).toBeUndefined();
      expect(surface.deleteById).toBeUndefined();
      expect(surface.remove).toBeUndefined();
    });
  });
});
