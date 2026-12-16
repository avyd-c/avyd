/*
 * Route handlers are read as values below so their decorator metadata can be
 * inspected. They are never invoked unbound.
 */
/* eslint-disable @typescript-eslint/unbound-method */
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { randomUUID } from 'crypto';
import { REQUIRED_CAPABILITIES } from '../../auth/decorators/capabilities.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { CapabilitiesGuard } from '../../auth/guards/capabilities.guard';
import {
  DataResult,
  MessageResult,
  PaginatedResult,
} from '../../common/response/result';
import { ResponseFactory } from '../../common/response/response.factory';
import { ListStationsDto } from '../dto/list-stations.dto';
import { StationController } from './station.controller';

const ownerId = randomUUID();

function stationView(overrides: Record<string, unknown> = {}) {
  const id = randomUUID();
  return {
    id,
    _id: id,
    name: 'Grill',
    isActive: true,
    sortOrder: 0,
    itemCount: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function setup() {
  const stationService = {
    list: jest.fn(),
    getById: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    assignItem: jest.fn(),
  };
  const results = new ResponseFactory();
  const controller = new StationController(stationService as never, results);
  return { controller, stationService };
}

describe('StationController', () => {
  it('lists as a paginated result scoped to the tenant', async () => {
    const { controller, stationService } = setup();
    stationService.list.mockResolvedValue({ items: [stationView()], total: 1 });
    const query = Object.assign(new ListStationsDto(), { page: 2, limit: 5 });

    const result = await controller.listStations(query, {
      userId: ownerId,
    } as never);

    expect(stationService.list).toHaveBeenCalledWith(ownerId, query);
    expect(result).toBeInstanceOf(PaginatedResult);
    expect(result).toMatchObject({ page: 2, limit: 5, total: 1 });
  });

  it('reads one station as plain data', async () => {
    const { controller, stationService } = setup();
    const view = stationView();
    stationService.getById.mockResolvedValue(view);

    const result = await controller.getStationById(
      { id: view.id } as never,
      { userId: ownerId } as never,
    );

    expect(stationService.getById).toHaveBeenCalledWith(ownerId, view.id);
    expect(result).toBeInstanceOf(DataResult);
  });

  it('creates with the created message key', async () => {
    const { controller, stationService } = setup();
    stationService.create.mockResolvedValue(stationView());
    const dto = { name: 'Grill' } as never;

    const result = await controller.createStation(dto, {
      userId: ownerId,
    } as never);

    expect(stationService.create).toHaveBeenCalledWith(ownerId, dto);
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('kitchen.station_created');
  });

  it('updates with the updated message key', async () => {
    const { controller, stationService } = setup();
    stationService.update.mockResolvedValue(stationView({ name: 'Bar' }));
    const dto = { id: randomUUID(), name: 'Bar' } as never;

    const result = await controller.updateStation(dto, {
      userId: ownerId,
    } as never);

    expect(stationService.update).toHaveBeenCalledWith(ownerId, dto);
    expect(result.messageKey).toBe('kitchen.station_updated');
  });

  it('assigns an item with its own message key', async () => {
    const { controller, stationService } = setup();
    stationService.assignItem.mockResolvedValue({
      itemId: randomUUID(),
      stationId: null,
    });
    const dto = { itemId: randomUUID() } as never;

    const result = await controller.assignItemStation(dto, {
      userId: ownerId,
    } as never);

    expect(stationService.assignItem).toHaveBeenCalledWith(ownerId, dto);
    expect(result.messageKey).toBe('kitchen.item_station_assigned');
  });

  it('deletes and answers with the deleted message only', async () => {
    const { controller, stationService } = setup();
    const id = randomUUID();
    stationService.remove.mockResolvedValue(undefined);

    const result = await controller.deleteStation(
      { id } as never,
      {
        userId: ownerId,
      } as never,
    );

    expect(stationService.remove).toHaveBeenCalledWith(ownerId, id);
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('kitchen.station_deleted');
  });
});

describe('StationController access rules (#203)', () => {
  type Handler = (...args: never[]) => unknown;

  const reads: Array<[string, Handler]> = [
    ['listStations', StationController.prototype.listStations],
    ['getStationById', StationController.prototype.getStationById],
  ];
  const writes: Array<[string, Handler]> = [
    ['createStation', StationController.prototype.createStation],
    ['updateStation', StationController.prototype.updateStation],
    ['assignItemStation', StationController.prototype.assignItemStation],
    ['deleteStation', StationController.prototype.deleteStation],
  ];

  function guardsOf(handler: Handler) {
    return (Reflect.getMetadata(GUARDS_METADATA, handler) ?? []) as unknown[];
  }

  it.each(reads)(
    '%s lets a kitchen token read (kitchen:read)',
    (_, handler) => {
      expect(
        Reflect.getMetadata(REQUIRED_CAPABILITIES, handler) as unknown,
      ).toEqual(['kitchen:read']);
      expect(guardsOf(handler)).toContain(CapabilitiesGuard);
    },
  );

  it.each(writes)(
    '%s is owner/admin configuration, not an employee route',
    (_, handler) => {
      // No capability is required: @Roles already excludes employee tokens,
      // so a kitchen token can never change routing or stations.
      expect(Reflect.getMetadata('roles', handler)).toEqual(['user', 'admin']);
      expect(guardsOf(handler)).toContain(JwtAuthGuard);
      expect(guardsOf(handler)).toContain(RolesGuard);
    },
  );
});
