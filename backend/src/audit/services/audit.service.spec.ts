/*
 * AuditService is a one-way door: every admin mutation appends exactly one
 * record, and nothing in the service can rewrite or remove one. Reads page
 * newest-first through the shared pagination getters.
 */

import { randomUUID } from 'crypto';
import { plainToInstance } from 'class-transformer';
import { AuditService } from './audit.service';
import {
  ListAuditLogsDto,
  ListTenantAuditLogsDto,
} from '../dto/list-audit-logs.dto';

const actorId = randomUUID();
const targetId = randomUUID();

function setup() {
  const auditRepository = {
    create: jest.fn(),
    list: jest.fn(),
  };
  const service = new AuditService(auditRepository as never);
  return { service, auditRepository };
}

describe('AuditService', () => {
  describe('record', () => {
    it('appends one entry carrying actor, action, target and details', async () => {
      const { service, auditRepository } = setup();
      const entry = {
        actorId,
        action: 'audit.user_updated',
        targetType: 'user',
        targetId,
        details: { name: 'Sara' },
      } as never;
      auditRepository.create.mockResolvedValue({ id: targetId });

      const result = await service.record(entry);

      expect(auditRepository.create).toHaveBeenCalledTimes(1);
      // No transaction was passed, so the second argument is explicitly absent.
      expect(auditRepository.create).toHaveBeenCalledWith(entry, undefined);
      expect(result).toEqual({ id: targetId });
    });

    it('returns the id of the appended row so the caller can trace the write', async () => {
      const { service, auditRepository } = setup();
      const id = randomUUID();
      auditRepository.create.mockResolvedValue({
        id,
        action: 'assistant.menu_item',
        targetId,
      });

      const result = await service.record({
        actorId,
        action: 'assistant.menu_item',
        targetType: 'item',
        targetId,
        source: 'assistant',
        requestId: randomUUID(),
        conversationId: randomUUID(),
      } as never);
      const traceId: string = result.id;

      expect(traceId).toBe(id);
    });

    it('exposes no update or delete path: the log is append-only', () => {
      const { service } = setup();

      // A rewrite or removal would need a method to call; there is none.
      const surface = service as unknown as Record<string, unknown>;
      expect(surface.update).toBeUndefined();
      expect(surface.delete).toBeUndefined();
      expect(surface.remove).toBeUndefined();
    });

    it('forwards the caller transaction so the audit row joins that write', async () => {
      const { service, auditRepository } = setup();
      const tx = { auditLog: { create: jest.fn() } } as never;
      const entry = {
        actorId,
        action: 'order.debt_settled',
        targetType: 'order',
        targetId,
      } as never;
      auditRepository.create.mockResolvedValue({ id: targetId });

      const result = await service.record(entry, tx);

      // The exact entry and the caller's transaction, nothing else.
      expect(auditRepository.create).toHaveBeenCalledWith(entry, tx);
      expect(result).toEqual({ id: targetId });
    });
  });

  describe('listAuditLogs', () => {
    it('pages newest-first with defaults and no filter', async () => {
      const { service, auditRepository } = setup();
      const page = { items: [{ id: targetId }], total: 1 };
      auditRepository.list.mockResolvedValue(page);

      const result = await service.listAuditLogs(
        plainToInstance(ListAuditLogsDto, {}),
      );

      // Defaults: page 1, limit 20, so nothing is skipped and no filter.
      expect(auditRepository.list).toHaveBeenCalledTimes(1);
      expect(auditRepository.list).toHaveBeenCalledWith({}, 0, 20);
      expect(result).toBe(page);
    });

    it('forwards the action and actor filters when the query carries them', async () => {
      const { service, auditRepository } = setup();
      auditRepository.list.mockResolvedValue({ items: [], total: 0 });

      await service.listAuditLogs(
        plainToInstance(ListAuditLogsDto, {
          action: 'audit.user_deleted',
          actorId,
        }),
      );

      expect(auditRepository.list).toHaveBeenCalledWith(
        { action: 'audit.user_deleted', actorId },
        0,
        20,
      );
    });

    it('coerces string pagination into skip and limit', async () => {
      const { service, auditRepository } = setup();
      auditRepository.list.mockResolvedValue({ items: [], total: 0 });

      const result = await service.listAuditLogs(
        plainToInstance(ListAuditLogsDto, { page: '3', limit: '5' }),
      );

      // Page 3 of 5 per page skips the first two pages.
      expect(auditRepository.list).toHaveBeenCalledWith({}, 10, 5);
      expect(result).toEqual({ items: [], total: 0 });
    });

    it('forwards the admin cross-tenant filter when the query carries it', async () => {
      const { service, auditRepository } = setup();
      const ownerId = randomUUID();
      auditRepository.list.mockResolvedValue({ items: [], total: 0 });

      await service.listAuditLogs(
        plainToInstance(ListAuditLogsDto, { ownerId }),
      );

      expect(auditRepository.list).toHaveBeenCalledWith({ ownerId }, 0, 20);
    });
  });

  describe('listTenantAuditLogs', () => {
    it('scopes the query to the caller tenant and nothing else', async () => {
      const { service, auditRepository } = setup();
      const ownerId = randomUUID();
      auditRepository.list.mockResolvedValue({ items: [], total: 0 });

      await service.listTenantAuditLogs(
        ownerId,
        plainToInstance(ListTenantAuditLogsDto, {}),
      );

      // The owner id comes from the token, not the query: there is no way for
      // one business to read another's rows through this method.
      expect(auditRepository.list).toHaveBeenCalledWith({ ownerId }, 0, 20);
    });

    it('answers an empty history for a malformed owner claim instead of querying', async () => {
      const { service, auditRepository } = setup();

      const result = await service.listTenantAuditLogs(
        'not-a-uuid',
        plainToInstance(ListTenantAuditLogsDto, {}),
      );

      expect(result).toEqual({ items: [], total: 0 });
      expect(auditRepository.list).not.toHaveBeenCalled();
    });

    it('keeps the action filter inside the tenant scope', async () => {
      const { service, auditRepository } = setup();
      const ownerId = randomUUID();
      auditRepository.list.mockResolvedValue({ items: [], total: 0 });

      await service.listTenantAuditLogs(
        ownerId,
        plainToInstance(ListTenantAuditLogsDto, {
          action: 'inventory.adjust_done',
          page: '2',
          limit: '5',
        }),
      );

      expect(auditRepository.list).toHaveBeenCalledWith(
        { ownerId, action: 'inventory.adjust_done' },
        5,
        5,
      );
    });
  });
});
