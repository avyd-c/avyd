/*
 * Route handlers are read as values below so their decorator metadata can be
 * inspected. They are never invoked unbound.
 */
/* eslint-disable @typescript-eslint/unbound-method */
import { ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ThrottlerGuard } from '@nestjs/throttler';
import { Reflector } from '@nestjs/core';
import { randomUUID } from 'crypto';
import { REQUIRED_CAPABILITIES } from '../../auth/decorators/capabilities.decorator';
import { CapabilitiesGuard } from '../../auth/guards/capabilities.guard';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { MessageResult, PaginatedResult } from '../../common/response/result';
import { ResponseFactory } from '../../common/response/response.factory';
import { ListWaitlistEntriesDto } from '../dto/list-waitlist-entries.dto';
import { WaitlistController } from './waitlist.controller';

const ownerId = randomUUID();
const entryId = randomUUID();

function waitlistView(overrides: Record<string, unknown> = {}) {
  return {
    id: entryId,
    _id: entryId,
    customerName: 'علی',
    customerPhone: '',
    partySize: 2,
    notes: '',
    status: 'waiting',
    createdAt: new Date(),
    ...overrides,
  };
}

function setup() {
  const waitlistService = {
    list: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };
  const results = new ResponseFactory();
  const controller = new WaitlistController(waitlistService as never, results);
  return { controller, waitlistService };
}

describe('WaitlistController', () => {
  it('lists as a paginated result with the DTO bounds', async () => {
    const { controller, waitlistService } = setup();
    waitlistService.list.mockResolvedValue({
      items: [waitlistView()],
      total: 1,
    });
    const query = Object.assign(new ListWaitlistEntriesDto(), {
      page: 2,
      limit: 5,
    });

    const result = await controller.listWaitlistEntries(query, {
      userId: ownerId,
    } as never);

    expect(waitlistService.list).toHaveBeenCalledWith(ownerId, query);
    expect(result).toBeInstanceOf(PaginatedResult);
    expect(result).toMatchObject({ page: 2, limit: 5, total: 1 });
  });

  it('creates with the created message key', async () => {
    const { controller, waitlistService } = setup();
    waitlistService.create.mockResolvedValue(waitlistView());
    const createBody = { customerName: 'علی', partySize: 2 } as never;

    const result = await controller.createWaitlistEntry(createBody, {
      userId: ownerId,
      role: 'user',
    } as never);

    expect(waitlistService.create).toHaveBeenCalledWith(
      ownerId,
      createBody,
      undefined,
    );
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('table.waitlist_created');
  });

  it('passes an employee token id as the audit actor, never as the tenant', async () => {
    const { controller, waitlistService } = setup();
    const employeeId = randomUUID();
    waitlistService.create.mockResolvedValue(waitlistView());

    await controller.createWaitlistEntry(
      { customerName: 'علی', partySize: 2 } as never,
      { userId: employeeId, ownerId, role: 'employee' } as never,
    );

    expect(waitlistService.create).toHaveBeenCalledWith(
      ownerId,
      expect.anything(),
      employeeId,
    );
  });

  it('updates with the updated message key', async () => {
    const { controller, waitlistService } = setup();
    waitlistService.update.mockResolvedValue(
      waitlistView({ status: 'seated' }),
    );
    const updateBody = { id: entryId, status: 'seated' } as never;

    const result = await controller.updateWaitlistEntry(updateBody, {
      userId: ownerId,
      role: 'user',
    } as never);

    expect(waitlistService.update).toHaveBeenCalledWith(
      ownerId,
      updateBody,
      undefined,
    );
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('table.waitlist_updated');
  });

  it('deletes and answers with the deleted message only', async () => {
    const { controller, waitlistService } = setup();
    waitlistService.remove.mockResolvedValue(undefined);

    const result = await controller.deleteWaitlistEntry(
      { id: entryId } as never,
      { userId: ownerId, role: 'user' } as never,
    );

    expect(waitlistService.remove).toHaveBeenCalledWith(
      ownerId,
      entryId,
      undefined,
    );
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('table.waitlist_deleted');
  });
});

describe('WaitlistController capability enforcement (#278)', () => {
  type Handler = (...args: never[]) => unknown;

  const reads: Array<[string, Handler]> = [
    ['listWaitlistEntries', WaitlistController.prototype.listWaitlistEntries],
  ];
  const writes: Array<[string, Handler]> = [
    ['createWaitlistEntry', WaitlistController.prototype.createWaitlistEntry],
    ['updateWaitlistEntry', WaitlistController.prototype.updateWaitlistEntry],
    ['deleteWaitlistEntry', WaitlistController.prototype.deleteWaitlistEntry],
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
  });

  it.each(writes)('%s requires tables:write', (_, handler: Handler) => {
    expect(
      Reflect.getMetadata(REQUIRED_CAPABILITIES, handler) as unknown,
    ).toEqual(['tables:write']);
    const guards = guardsOf(handler);
    expect(guards.indexOf(JwtAuthGuard)).toBeGreaterThanOrEqual(0);
    expect(guards.indexOf(RolesGuard)).toBeGreaterThan(
      guards.indexOf(JwtAuthGuard),
    );
    expect(guards.indexOf(CapabilitiesGuard)).toBeGreaterThan(
      guards.indexOf(RolesGuard),
    );
    // Both throttling halves: @Throttle alone enforces nothing.
    expect(guards).toContain(ThrottlerGuard);
  });

  it('denies an employee without tables:read and reads nothing', async () => {
    const { controller, waitlistService } = setup();
    const handler: Handler = WaitlistController.prototype.listWaitlistEntries;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, { role: 'employee', capabilities: [] });

    const list = async () => {
      guard.canActivate(ctx);
      return controller.listWaitlistEntries(
        Object.assign(new ListWaitlistEntriesDto(), { page: 1, limit: 20 }),
        { userId: randomUUID(), ownerId, role: 'employee' } as never,
      );
    };

    await expect(list()).rejects.toThrow(ForbiddenException);
    expect(waitlistService.list).not.toHaveBeenCalled();
  });

  it('leaves the owner and admin unlimited', () => {
    const guard = new CapabilitiesGuard(new Reflector());
    const handler: Handler = WaitlistController.prototype.listWaitlistEntries;

    expect(guard.canActivate(callerContext(handler, { role: 'user' }))).toBe(
      true,
    );
    expect(guard.canActivate(callerContext(handler, { role: 'admin' }))).toBe(
      true,
    );
  });
});
