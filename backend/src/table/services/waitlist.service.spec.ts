import { BadRequestException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ListWaitlistEntriesDto } from '../dto/list-waitlist-entries.dto';
import { WaitlistService } from './waitlist.service';

const ownerId = randomUUID();
const entryId = randomUUID();
const employeeId = randomUUID();

function setup() {
  const waitlistRepository = {
    create: jest.fn(),
    findOwnedById: jest.fn(),
    updateStatus: jest.fn(),
    delete: jest.fn(),
    list: jest.fn().mockResolvedValue({ items: [], total: 0 }),
  };
  const auditService = {
    record: jest.fn().mockResolvedValue({ id: randomUUID() }),
  };
  const tx = { marker: 'tx' };
  const prisma = {
    $transaction: jest.fn((work: (client: unknown) => unknown) => work(tx)),
  };
  const service = new WaitlistService(
    waitlistRepository as never,
    auditService as never,
    prisma as never,
  );
  return { service, waitlistRepository, auditService, prisma, tx };
}

/** One stored waitlist row as the repository hands it back. */
function waitlistRow(overrides: Record<string, unknown> = {}) {
  return {
    id: entryId,
    userId: ownerId,
    customerName: 'علی',
    customerPhone: '',
    partySize: 2,
    notes: '',
    status: 'waiting',
    createdAt: new Date('2026-12-20T18:00:00.000Z'),
    ...overrides,
  };
}

function createDto(overrides: Record<string, unknown> = {}) {
  return { customerName: 'علی', partySize: 2, ...overrides } as never;
}

describe('WaitlistService', () => {
  describe('create', () => {
    it('stores the entry under the caller tenant and audits it in the same transaction', async () => {
      const ctx = setup();
      ctx.waitlistRepository.create.mockResolvedValue(waitlistRow());

      const result = await ctx.service.create(ownerId, createDto(), employeeId);

      expect(ctx.waitlistRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: ownerId,
          customerName: 'علی',
          partySize: 2,
        }),
        ctx.tx,
      );
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          ownerId,
          action: 'table.waitlist_created',
          targetType: 'waitlist',
          targetId: entryId,
          details: expect.objectContaining({ employeeId }) as unknown,
        }),
        ctx.tx,
      );
      expect(result).toMatchObject({ _id: entryId, status: 'waiting' });
      expect(result).not.toHaveProperty('userId');
    });

    it('rejects a non-positive party size before writing', async () => {
      const ctx = setup();

      await expect(
        ctx.service.create(ownerId, createDto({ partySize: 0 })),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(ctx.waitlistRepository.create).not.toHaveBeenCalled();
      expect(ctx.prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('list', () => {
    it('reads the tenant queue with the DTO bounds', async () => {
      const ctx = setup();
      const query = Object.assign(new ListWaitlistEntriesDto(), {
        page: 2,
        limit: 10,
        status: 'waiting',
      });

      await ctx.service.list(ownerId, query);

      expect(ctx.waitlistRepository.list).toHaveBeenCalledWith(ownerId, {
        status: 'waiting',
        skip: 10,
        limit: 10,
      });
    });
  });

  describe('update', () => {
    it('reports a foreign entry as absent and writes nothing', async () => {
      const ctx = setup();
      ctx.waitlistRepository.findOwnedById.mockResolvedValue(null);

      await expect(
        ctx.service.update(ownerId, { id: entryId, status: 'seated' } as never),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(ctx.waitlistRepository.updateStatus).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('rejects a transition out of a terminal status', async () => {
      const ctx = setup();
      ctx.waitlistRepository.findOwnedById.mockResolvedValue(
        waitlistRow({ status: 'seated' }),
      );

      await expect(
        ctx.service.update(ownerId, {
          id: entryId,
          status: 'waiting',
        } as never),
      ).rejects.toMatchObject({ message: 'table.waitlist_status_invalid' });
      expect(ctx.waitlistRepository.updateStatus).not.toHaveBeenCalled();
    });

    it('moves a waiting entry to seated and audits from → to', async () => {
      const ctx = setup();
      ctx.waitlistRepository.findOwnedById.mockResolvedValue(waitlistRow());
      ctx.waitlistRepository.updateStatus.mockResolvedValue(
        waitlistRow({ status: 'seated' }),
      );

      const result = await ctx.service.update(
        ownerId,
        { id: entryId, status: 'seated' } as never,
        employeeId,
      );

      expect(ctx.waitlistRepository.updateStatus).toHaveBeenCalledWith(
        ownerId,
        entryId,
        'waiting',
        'seated',
        ctx.tx,
      );
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'table.waitlist_updated',
          details: expect.objectContaining({
            from: 'waiting',
            status: 'seated',
            employeeId,
          }) as unknown,
        }),
        ctx.tx,
      );
      expect(result).toMatchObject({ status: 'seated' });
    });

    it('answers a lost status race as invalid and writes no audit row', async () => {
      const ctx = setup();
      ctx.waitlistRepository.findOwnedById
        .mockResolvedValueOnce(waitlistRow({ status: 'waiting' }))
        .mockResolvedValueOnce(waitlistRow({ status: 'cancelled' }));
      ctx.waitlistRepository.updateStatus.mockResolvedValue(null);

      await expect(
        ctx.service.update(ownerId, {
          id: entryId,
          status: 'seated',
        } as never),
      ).rejects.toMatchObject({ message: 'table.waitlist_status_invalid' });
      expect(ctx.waitlistRepository.updateStatus).toHaveBeenCalledTimes(1);
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('reports a vanished entry when the guarded update matched nothing', async () => {
      const ctx = setup();
      ctx.waitlistRepository.findOwnedById
        .mockResolvedValueOnce(waitlistRow())
        .mockResolvedValueOnce(null);
      ctx.waitlistRepository.updateStatus.mockResolvedValue(null);

      await expect(
        ctx.service.update(ownerId, {
          id: entryId,
          status: 'cancelled',
        } as never),
      ).rejects.toMatchObject({ message: 'table.waitlist_not_found' });
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('reports a foreign entry as absent and deletes nothing', async () => {
      const ctx = setup();
      ctx.waitlistRepository.findOwnedById.mockResolvedValue(null);

      await expect(ctx.service.remove(ownerId, entryId)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(ctx.waitlistRepository.delete).not.toHaveBeenCalled();
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });

    it('deletes the owned entry and audits it', async () => {
      const ctx = setup();
      ctx.waitlistRepository.findOwnedById.mockResolvedValue(waitlistRow());
      ctx.waitlistRepository.delete.mockResolvedValue(true);

      await ctx.service.remove(ownerId, entryId, employeeId);

      expect(ctx.waitlistRepository.delete).toHaveBeenCalledWith(
        ownerId,
        entryId,
        ctx.tx,
      );
      expect(ctx.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'table.waitlist_deleted',
          targetType: 'waitlist',
          targetId: entryId,
        }),
        ctx.tx,
      );
    });

    it('writes no audit row when the delete lost its race', async () => {
      const ctx = setup();
      ctx.waitlistRepository.findOwnedById.mockResolvedValue(waitlistRow());
      ctx.waitlistRepository.delete.mockResolvedValue(false);

      await expect(ctx.service.remove(ownerId, entryId)).rejects.toMatchObject({
        message: 'table.waitlist_not_found',
      });
      expect(ctx.auditService.record).not.toHaveBeenCalled();
    });
  });
});
