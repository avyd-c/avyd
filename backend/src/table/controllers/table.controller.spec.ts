/*
 * Route handlers are read as values below so their decorator metadata can be
 * inspected. They are never invoked unbound.
 */
/* eslint-disable @typescript-eslint/unbound-method */
import { ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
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
import { ListTablesDto } from '../dto/list-tables.dto';
import { TableController } from './table.controller';

const ownerId = randomUUID();
const tableId = randomUUID();

function tableView(overrides: Record<string, unknown> = {}) {
  return {
    id: tableId,
    _id: tableId,
    label: 'T-4',
    capacity: 4,
    isActive: true,
    floorSectionId: null,
    occupied: false,
    activeOrderCount: 0,
    reserved: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function setup() {
  const tableService = {
    list: jest.fn(),
    getById: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };
  const results = new ResponseFactory();
  const controller = new TableController(tableService as never, results);
  return { controller, tableService };
}

describe('TableController', () => {
  it('lists as a paginated result with the DTO bounds', async () => {
    const { controller, tableService } = setup();
    tableService.list.mockResolvedValue({ items: [tableView()], total: 1 });
    const query = Object.assign(new ListTablesDto(), { page: 2, limit: 5 });

    const result = await controller.listTables(query, {
      userId: ownerId,
    } as never);

    expect(tableService.list).toHaveBeenCalledWith(ownerId, query);
    expect(result).toBeInstanceOf(PaginatedResult);
    expect(result).toMatchObject({ page: 2, limit: 5, total: 1 });
  });

  it('reads one table as plain data', async () => {
    const { controller, tableService } = setup();
    tableService.getById.mockResolvedValue(tableView());

    const result = await controller.getTableById(
      { id: tableId } as never,
      { userId: ownerId } as never,
    );

    expect(tableService.getById).toHaveBeenCalledWith(ownerId, tableId);
    expect(result).toBeInstanceOf(DataResult);
    expect(result).toMatchObject({ data: { id: tableId } });
  });

  it('creates with the created message key', async () => {
    const { controller, tableService } = setup();
    tableService.create.mockResolvedValue(tableView());
    const dto = { label: 'T-4', capacity: 4 } as never;

    const result = await controller.createTable(dto, {
      userId: ownerId,
      role: 'user',
    } as never);

    expect(tableService.create).toHaveBeenCalledWith(ownerId, dto, undefined);
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('table.created');
  });

  it('passes an employee token id as the audit actor, never as the tenant', async () => {
    const { controller, tableService } = setup();
    const employeeId = randomUUID();
    tableService.create.mockResolvedValue(tableView());

    await controller.createTable(
      { label: 'T-4', capacity: 4 } as never,
      {
        userId: employeeId,
        ownerId,
        role: 'employee',
      } as never,
    );

    expect(tableService.create).toHaveBeenCalledWith(
      ownerId,
      expect.anything(),
      employeeId,
    );
  });

  it('updates with the updated message key', async () => {
    const { controller, tableService } = setup();
    tableService.update.mockResolvedValue(tableView({ capacity: 8 }));
    const dto = { id: tableId, capacity: 8 } as never;

    const result = await controller.updateTable(dto, {
      userId: ownerId,
      role: 'user',
    } as never);

    expect(tableService.update).toHaveBeenCalledWith(ownerId, dto, undefined);
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('table.updated');
  });

  it('deletes and answers with the deleted message only', async () => {
    const { controller, tableService } = setup();
    tableService.remove.mockResolvedValue(undefined);

    const result = await controller.deleteTable(
      { id: tableId } as never,
      { userId: ownerId, role: 'user' } as never,
    );

    expect(tableService.remove).toHaveBeenCalledWith(
      ownerId,
      tableId,
      undefined,
    );
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('table.deleted');
  });
});

describe('TableController capability enforcement (#277)', () => {
  type Handler = (...args: never[]) => unknown;

  const reads: Array<[string, Handler]> = [
    ['listTables', TableController.prototype.listTables],
    ['getTableById', TableController.prototype.getTableById],
  ];
  const writes: Array<[string, Handler]> = [
    ['createTable', TableController.prototype.createTable],
    ['updateTable', TableController.prototype.updateTable],
    ['deleteTable', TableController.prototype.deleteTable],
  ];

  function guardsOf(handler: Handler) {
    return (Reflect.getMetadata(GUARDS_METADATA, handler) ?? []) as unknown[];
  }

  function callerContext(handler: Handler, user: Record<string, unknown>) {
    return {
      getHandler: () => handler,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    } as never;
  }

  it.each(reads)('%s requires tables:read', (_, handler: Handler) => {
    const guards = guardsOf(handler);

    expect(
      Reflect.getMetadata(REQUIRED_CAPABILITIES, handler) as unknown,
    ).toEqual(['tables:read']);
    expect(guards.indexOf(JwtAuthGuard)).toBeGreaterThanOrEqual(0);
    expect(guards.indexOf(RolesGuard)).toBeGreaterThan(
      guards.indexOf(JwtAuthGuard),
    );
    expect(guards.indexOf(CapabilitiesGuard)).toBeGreaterThan(
      guards.indexOf(RolesGuard),
    );
  });

  it.each(writes)('%s requires tables:write', (_, handler: Handler) => {
    expect(
      Reflect.getMetadata(REQUIRED_CAPABILITIES, handler) as unknown,
    ).toEqual(['tables:write']);
    expect(guardsOf(handler)).toContain(CapabilitiesGuard);
  });

  it('denies an employee without tables:read and reads nothing', async () => {
    const { controller, tableService } = setup();
    const handler: Handler = TableController.prototype.listTables;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, { role: 'employee', capabilities: [] });

    const list = async () => {
      guard.canActivate(ctx);
      return controller.listTables(
        Object.assign(new ListTablesDto(), { page: 1, limit: 20 }),
        { userId: randomUUID(), ownerId, role: 'employee' } as never,
      );
    };

    await expect(list()).rejects.toThrow(ForbiddenException);
    expect(tableService.list).not.toHaveBeenCalled();
  });

  it('leaves the owner and admin unlimited', () => {
    const guard = new CapabilitiesGuard(new Reflector());
    const handler: Handler = TableController.prototype.listTables;

    expect(guard.canActivate(callerContext(handler, { role: 'user' }))).toBe(
      true,
    );
    expect(guard.canActivate(callerContext(handler, { role: 'admin' }))).toBe(
      true,
    );
  });
});
