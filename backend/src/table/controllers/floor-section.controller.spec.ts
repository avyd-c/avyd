/*
 * Route handlers are read as values below so their decorator metadata can be
 * inspected. They are never invoked unbound.
 */
/* eslint-disable @typescript-eslint/unbound-method */
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { randomUUID } from 'crypto';
import { REQUIRED_CAPABILITIES } from '../../auth/decorators/capabilities.decorator';
import { CapabilitiesGuard } from '../../auth/guards/capabilities.guard';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import {
  DataResult,
  MessageResult,
  PaginatedResult,
} from '../../common/response/result';
import { ResponseFactory } from '../../common/response/response.factory';
import { ListFloorSectionsDto } from '../dto/list-floor-sections.dto';
import { FloorSectionController } from './floor-section.controller';

const ownerId = randomUUID();
const sectionId = randomUUID();

function sectionView(overrides: Record<string, unknown> = {}) {
  return {
    id: sectionId,
    _id: sectionId,
    name: 'سالن اصلی',
    sortOrder: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function setup() {
  const tableService = {
    listFloorSections: jest.fn(),
    getFloorSectionById: jest.fn(),
    createFloorSection: jest.fn(),
    updateFloorSection: jest.fn(),
    removeFloorSection: jest.fn(),
  };
  const results = new ResponseFactory();
  const controller = new FloorSectionController(tableService as never, results);
  return { controller, tableService };
}

describe('FloorSectionController', () => {
  it('lists the tenant as a paginated result', async () => {
    const { controller, tableService } = setup();
    tableService.listFloorSections.mockResolvedValue({
      items: [sectionView()],
      total: 1,
    });
    const query = Object.assign(new ListFloorSectionsDto(), {
      page: 2,
      limit: 5,
    });

    const result = await controller.listFloorSections(query, {
      userId: ownerId,
    } as never);

    expect(tableService.listFloorSections).toHaveBeenCalledWith(ownerId, query);
    expect(result).toBeInstanceOf(PaginatedResult);
    expect(result).toMatchObject({ page: 2, limit: 5, total: 1 });
  });

  it('reads one section as plain data', async () => {
    const { controller, tableService } = setup();
    tableService.getFloorSectionById.mockResolvedValue(sectionView());

    const result = await controller.getFloorSectionById(
      { id: sectionId } as never,
      { userId: ownerId } as never,
    );

    expect(tableService.getFloorSectionById).toHaveBeenCalledWith(
      ownerId,
      sectionId,
    );
    expect(result).toBeInstanceOf(DataResult);
  });

  it('creates with the created message key', async () => {
    const { controller, tableService } = setup();
    tableService.createFloorSection.mockResolvedValue(sectionView());

    const result = await controller.createFloorSection(
      { name: 'سالن اصلی' } as never,
      { userId: ownerId, role: 'user' } as never,
    );

    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('table.floor_section_created');
  });

  it('updates with the updated message key', async () => {
    const { controller, tableService } = setup();
    tableService.updateFloorSection.mockResolvedValue(
      sectionView({ name: 'تراس' }),
    );

    const result = await controller.updateFloorSection(
      { id: sectionId, name: 'تراس' } as never,
      { userId: ownerId, role: 'user' } as never,
    );

    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('table.floor_section_updated');
  });

  it('deletes and answers with the deleted message only', async () => {
    const { controller, tableService } = setup();
    tableService.removeFloorSection.mockResolvedValue(undefined);

    const result = await controller.deleteFloorSection(
      { id: sectionId } as never,
      { userId: ownerId, role: 'user' } as never,
    );

    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('table.floor_section_deleted');
  });
});

describe('FloorSectionController capability enforcement (#277)', () => {
  type Handler = (...args: never[]) => unknown;

  function guardsOf(handler: Handler) {
    return (Reflect.getMetadata(GUARDS_METADATA, handler) ?? []) as unknown[];
  }

  it('requires tables:read on reads and tables:write on writes', () => {
    const reads: Handler[] = [
      FloorSectionController.prototype.listFloorSections,
      FloorSectionController.prototype.getFloorSectionById,
    ];
    const writes: Handler[] = [
      FloorSectionController.prototype.createFloorSection,
      FloorSectionController.prototype.updateFloorSection,
      FloorSectionController.prototype.deleteFloorSection,
    ];

    for (const handler of reads) {
      expect(
        Reflect.getMetadata(REQUIRED_CAPABILITIES, handler) as unknown,
      ).toEqual(['tables:read']);
      const guards = guardsOf(handler);
      expect(guards.indexOf(JwtAuthGuard)).toBeGreaterThanOrEqual(0);
      expect(guards.indexOf(RolesGuard)).toBeGreaterThan(
        guards.indexOf(JwtAuthGuard),
      );
      expect(guards.indexOf(CapabilitiesGuard)).toBeGreaterThan(
        guards.indexOf(RolesGuard),
      );
    }
    for (const handler of writes) {
      expect(
        Reflect.getMetadata(REQUIRED_CAPABILITIES, handler) as unknown,
      ).toEqual(['tables:write']);
    }
  });
});
