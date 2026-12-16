import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { StationService } from './station.service';

const ownerId = randomUUID();

/** One stored station row. */
function stationRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    ownerId,
    name: 'Grill',
    isActive: true,
    sortOrder: 0,
    createdAt: new Date('2026-12-16T10:00:00.000Z'),
    updatedAt: new Date('2026-12-16T10:00:00.000Z'),
    ...overrides,
  };
}

/** A station read with its routed-item count. */
function stationWithCount(
  overrides: Record<string, unknown> = {},
  itemCount = 0,
) {
  return { ...stationRow(overrides), _count: { items: itemCount } };
}

function setup() {
  const stationRepo = {
    create: jest.fn(),
    findOwnedById: jest.fn(),
    findOwnedByName: jest.fn().mockResolvedValue(null),
    list: jest.fn().mockResolvedValue({ stations: [], total: 0 }),
    update: jest.fn(),
    delete: jest.fn(),
    findOwnedItem: jest.fn(),
    assignItem: jest.fn(),
  };
  const service = new StationService(stationRepo as never);
  return { service, stationRepo };
}

describe('StationService', () => {
  describe('create', () => {
    it('writes the tenant owner and returns the wire id', async () => {
      const { service, stationRepo } = setup();
      const row = stationRow();
      stationRepo.create.mockResolvedValue(row);

      const res = await service.create(ownerId, {
        name: 'Grill',
      } as never);

      expect(stationRepo.create).toHaveBeenCalledWith({
        ownerId,
        name: 'Grill',
      });
      expect(res).toMatchObject({ id: row.id, _id: row.id, itemCount: 0 });
    });

    it('refuses a duplicate name without writing', async () => {
      const { service, stationRepo } = setup();
      stationRepo.findOwnedByName.mockResolvedValue(stationRow());

      await expect(
        service.create(ownerId, { name: 'Grill' } as never),
      ).rejects.toThrow(ConflictException);

      expect(stationRepo.create).not.toHaveBeenCalled();
    });

    it('maps a lost unique race to the same conflict', async () => {
      const { service, stationRepo } = setup();
      stationRepo.create.mockRejectedValue({ code: 'P2002' });

      await expect(
        service.create(ownerId, { name: 'Grill' } as never),
      ).rejects.toThrow('kitchen.station_name_exists');
    });
  });

  describe('list', () => {
    it('scopes to the tenant and reports each routed-item count', async () => {
      const { service, stationRepo } = setup();
      stationRepo.list.mockResolvedValue({
        stations: [stationWithCount({ name: 'Bar' }, 3)],
        total: 1,
      });

      const res = await service.list(ownerId, {
        pageNumber: 1,
        pageSize: 20,
      } as never);

      expect(stationRepo.list).toHaveBeenCalledWith(ownerId, {
        isActive: undefined,
        skip: 0,
        limit: 20,
      });
      expect(res.items[0]).toMatchObject({ name: 'Bar', itemCount: 3 });
      expect(res.total).toBe(1);
    });
  });

  describe('getById', () => {
    it('answers 404 for another tenant’s station', async () => {
      const { service, stationRepo } = setup();
      stationRepo.findOwnedById.mockResolvedValue(null);

      await expect(service.getById(ownerId, randomUUID())).rejects.toThrow(
        new NotFoundException('kitchen.station_not_found'),
      );
    });
  });

  describe('update', () => {
    it('refuses an empty update', async () => {
      const { service, stationRepo } = setup();
      stationRepo.findOwnedById.mockResolvedValue(stationWithCount());

      await expect(
        service.update(ownerId, { id: randomUUID() } as never),
      ).rejects.toThrow(BadRequestException);

      expect(stationRepo.update).not.toHaveBeenCalled();
    });

    it('refuses to rename onto another station’s name', async () => {
      const { service, stationRepo } = setup();
      const existing = stationWithCount({ id: randomUUID(), name: 'Grill' });
      stationRepo.findOwnedById.mockResolvedValue(existing);
      stationRepo.findOwnedByName.mockResolvedValue(
        stationRow({ id: randomUUID(), name: 'Bar' }),
      );

      await expect(
        service.update(ownerId, { id: existing.id, name: 'Bar' } as never),
      ).rejects.toThrow(ConflictException);

      expect(stationRepo.update).not.toHaveBeenCalled();
    });

    it('answers 404 when the row vanished before the guarded write', async () => {
      const { service, stationRepo } = setup();
      stationRepo.findOwnedById.mockResolvedValue(stationWithCount());
      stationRepo.update.mockResolvedValue(null);

      await expect(
        service.update(ownerId, { id: randomUUID(), isActive: false } as never),
      ).rejects.toThrow(NotFoundException);
    });

    it('answers 404 for another tenant’s station before any write', async () => {
      const { service, stationRepo } = setup();
      stationRepo.findOwnedById.mockResolvedValue(null);

      await expect(
        service.update(ownerId, { id: randomUUID(), name: 'Bar' } as never),
      ).rejects.toThrow(new NotFoundException('kitchen.station_not_found'));

      expect(stationRepo.update).not.toHaveBeenCalled();
    });

    it('maps a lost unique race on update to the same conflict as create', async () => {
      const { service, stationRepo } = setup();
      const existing = stationWithCount();
      stationRepo.findOwnedById.mockResolvedValue(existing);
      stationRepo.update.mockRejectedValue({ code: 'P2002' });

      await expect(
        service.update(ownerId, { id: existing.id, name: 'Bar' } as never),
      ).rejects.toThrow(new ConflictException('kitchen.station_name_exists'));
    });
  });

  describe('remove', () => {
    it('deletes nothing for a foreign id (404, never 403)', async () => {
      const { service, stationRepo } = setup();
      stationRepo.findOwnedById.mockResolvedValue(null);

      await expect(service.remove(ownerId, randomUUID())).rejects.toThrow(
        NotFoundException,
      );

      expect(stationRepo.delete).not.toHaveBeenCalled();
    });

    it('deletes an owned station', async () => {
      const { service, stationRepo } = setup();
      const existing = stationWithCount();
      stationRepo.findOwnedById.mockResolvedValue(existing);
      stationRepo.delete.mockResolvedValue(true);

      await service.remove(ownerId, existing.id);

      expect(stationRepo.delete).toHaveBeenCalledWith(ownerId, existing.id);
    });
  });

  describe('assignItem', () => {
    it('routes an item to exactly one station through the single station column', async () => {
      const { service, stationRepo } = setup();
      const itemId = randomUUID();
      const stationId = randomUUID();
      stationRepo.findOwnedItem.mockResolvedValue({ id: itemId, stationId });
      stationRepo.findOwnedById.mockResolvedValue(stationWithCount());
      stationRepo.assignItem.mockResolvedValue(true);

      const res = await service.assignItem(ownerId, {
        itemId,
        stationId,
      } as never);

      // One write, one column: a second station can only replace the first.
      expect(stationRepo.assignItem).toHaveBeenCalledTimes(1);
      expect(stationRepo.assignItem).toHaveBeenCalledWith(
        ownerId,
        itemId,
        stationId,
      );
      expect(res).toEqual({ itemId, stationId });
    });

    it('unroutes an item when no station is given', async () => {
      const { service, stationRepo } = setup();
      const itemId = randomUUID();
      stationRepo.findOwnedItem.mockResolvedValue({
        id: itemId,
        stationId: null,
      });
      stationRepo.assignItem.mockResolvedValue(true);

      const res = await service.assignItem(ownerId, { itemId } as never);

      expect(stationRepo.assignItem).toHaveBeenCalledWith(
        ownerId,
        itemId,
        null,
      );
      expect(res).toEqual({ itemId, stationId: null });
    });

    it('refuses a foreign item without writing', async () => {
      const { service, stationRepo } = setup();
      stationRepo.findOwnedItem.mockResolvedValue(null);

      await expect(
        service.assignItem(ownerId, { itemId: randomUUID() } as never),
      ).rejects.toThrow(new NotFoundException('menu.item_not_found'));

      expect(stationRepo.assignItem).not.toHaveBeenCalled();
    });

    it('refuses a station of another tenant without writing', async () => {
      const { service, stationRepo } = setup();
      stationRepo.findOwnedItem.mockResolvedValue({
        id: randomUUID(),
        stationId: null,
      });
      stationRepo.findOwnedById.mockResolvedValue(null);

      await expect(
        service.assignItem(ownerId, {
          itemId: randomUUID(),
          stationId: randomUUID(),
        } as never),
      ).rejects.toThrow(new NotFoundException('kitchen.station_not_found'));

      expect(stationRepo.assignItem).not.toHaveBeenCalled();
    });

    it('maps a station deleted mid-assignment to 404, never a 500', async () => {
      const { service, stationRepo } = setup();
      const itemId = randomUUID();
      const stationId = randomUUID();
      stationRepo.findOwnedItem.mockResolvedValue({
        id: itemId,
        stationId: null,
      });
      // The ownership check still saw it; the FK then refused the write.
      stationRepo.findOwnedById.mockResolvedValue(stationWithCount());
      stationRepo.assignItem.mockRejectedValue({ code: 'P2003' });

      await expect(
        service.assignItem(ownerId, { itemId, stationId } as never),
      ).rejects.toThrow(new NotFoundException('kitchen.station_not_found'));
    });
  });
});
