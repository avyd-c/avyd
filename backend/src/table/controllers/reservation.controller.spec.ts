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
import {
  DataResult,
  MessageResult,
  PaginatedResult,
} from '../../common/response/result';
import { ResponseFactory } from '../../common/response/response.factory';
import { ListReservationsDto } from '../dto/list-reservations.dto';
import { ReservationController } from './reservation.controller';

const ownerId = randomUUID();
const reservationId = randomUUID();

function reservationView(overrides: Record<string, unknown> = {}) {
  return {
    id: reservationId,
    _id: reservationId,
    tableId: randomUUID(),
    customerName: 'سارا',
    customerPhone: '',
    startsAt: new Date('2026-12-20T18:00:00.000Z'),
    endsAt: new Date('2026-12-20T19:30:00.000Z'),
    partySize: 4,
    notes: '',
    status: 'pending',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function setup() {
  const reservationService = {
    list: jest.fn(),
    getById: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };
  const results = new ResponseFactory();
  const controller = new ReservationController(
    reservationService as never,
    results,
  );
  return { controller, reservationService };
}

describe('ReservationController', () => {
  it('lists as a paginated result with the DTO bounds', async () => {
    const { controller, reservationService } = setup();
    reservationService.list.mockResolvedValue({
      items: [reservationView()],
      total: 1,
    });
    const query = Object.assign(new ListReservationsDto(), {
      page: 2,
      limit: 5,
    });

    const result = await controller.listReservations(query, {
      userId: ownerId,
    } as never);

    expect(reservationService.list).toHaveBeenCalledWith(ownerId, query);
    expect(result).toBeInstanceOf(PaginatedResult);
    expect(result).toMatchObject({ page: 2, limit: 5, total: 1 });
  });

  it('reads one reservation as plain data', async () => {
    const { controller, reservationService } = setup();
    reservationService.getById.mockResolvedValue(reservationView());

    const result = await controller.getReservationById(
      { id: reservationId } as never,
      { userId: ownerId } as never,
    );

    expect(reservationService.getById).toHaveBeenCalledWith(
      ownerId,
      reservationId,
    );
    expect(result).toBeInstanceOf(DataResult);
    expect(result).toMatchObject({ data: { id: reservationId } });
  });

  it('creates with the created message key', async () => {
    const { controller, reservationService } = setup();
    reservationService.create.mockResolvedValue(reservationView());
    const dto = { tableId: randomUUID() } as never;

    const result = await controller.createReservation(dto, {
      userId: ownerId,
      role: 'user',
    } as never);

    expect(reservationService.create).toHaveBeenCalledWith(
      ownerId,
      dto,
      undefined,
    );
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('table.reservation_created');
  });

  it('passes an employee token id as the audit actor, never as the tenant', async () => {
    const { controller, reservationService } = setup();
    const employeeId = randomUUID();
    reservationService.create.mockResolvedValue(reservationView());

    await controller.createReservation(
      { tableId: randomUUID() } as never,
      {
        userId: employeeId,
        ownerId,
        role: 'employee',
      } as never,
    );

    expect(reservationService.create).toHaveBeenCalledWith(
      ownerId,
      expect.anything(),
      employeeId,
    );
  });

  it('updates with the updated message key', async () => {
    const { controller, reservationService } = setup();
    reservationService.update.mockResolvedValue(reservationView());
    const dto = { id: reservationId, notes: 'x' } as never;

    const result = await controller.updateReservation(dto, {
      userId: ownerId,
      role: 'user',
    } as never);

    expect(reservationService.update).toHaveBeenCalledWith(
      ownerId,
      dto,
      undefined,
    );
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('table.reservation_updated');
  });

  it('deletes and answers with the deleted message only', async () => {
    const { controller, reservationService } = setup();
    reservationService.remove.mockResolvedValue(undefined);

    const result = await controller.deleteReservation(
      { id: reservationId } as never,
      { userId: ownerId, role: 'user' } as never,
    );

    expect(reservationService.remove).toHaveBeenCalledWith(
      ownerId,
      reservationId,
      undefined,
    );
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('table.reservation_deleted');
  });
});

describe('ReservationController capability enforcement (#278)', () => {
  type Handler = (...args: never[]) => unknown;

  const reads: Array<[string, Handler]> = [
    ['listReservations', ReservationController.prototype.listReservations],
    ['getReservationById', ReservationController.prototype.getReservationById],
  ];
  const writes: Array<[string, Handler]> = [
    ['createReservation', ReservationController.prototype.createReservation],
    ['updateReservation', ReservationController.prototype.updateReservation],
    ['deleteReservation', ReservationController.prototype.deleteReservation],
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
    const { controller, reservationService } = setup();
    const handler: Handler = ReservationController.prototype.listReservations;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, { role: 'employee', capabilities: [] });

    const list = async () => {
      guard.canActivate(ctx);
      return controller.listReservations(
        Object.assign(new ListReservationsDto(), { page: 1, limit: 20 }),
        { userId: randomUUID(), ownerId, role: 'employee' } as never,
      );
    };

    await expect(list()).rejects.toThrow(ForbiddenException);
    expect(reservationService.list).not.toHaveBeenCalled();
  });

  it('leaves the owner and admin unlimited', () => {
    const guard = new CapabilitiesGuard(new Reflector());
    const handler: Handler = ReservationController.prototype.listReservations;

    expect(guard.canActivate(callerContext(handler, { role: 'user' }))).toBe(
      true,
    );
    expect(guard.canActivate(callerContext(handler, { role: 'admin' }))).toBe(
      true,
    );
  });
});
