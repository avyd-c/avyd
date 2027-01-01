/*
 * Route handlers are read as values below so their decorator metadata can be
 * inspected. They are never invoked unbound.
 */
/* eslint-disable @typescript-eslint/unbound-method */
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { ThrottlerGuard } from '@nestjs/throttler';
import { randomUUID } from 'crypto';
import { REQUIRED_CAPABILITIES } from 'src/auth/decorators/capabilities.decorator';
import { CapabilitiesGuard } from 'src/auth/guards/capabilities.guard';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { OrderController } from './order.controller';
import { OrdersController } from './orders.controller';
import { ResponseFactory } from 'src/common/response/response.factory';
import {
  DataResult,
  MessageResult,
  PaginatedResult,
} from 'src/common/response/result';
import { TrendOrdersDto } from '../dto/trend-orders.dto';
import { OrderService } from '../services/order.service';

const ownerId = randomUUID();
const orderId = randomUUID();

function orderView(overrides: Record<string, unknown> = {}) {
  return {
    id: orderId,
    userId: ownerId,
    orderNumber: 'A-1001',
    status: 'pending',
    total: 210000,
    ...overrides,
  };
}

function setup() {
  const orderService = {
    createPublicOrder: jest.fn(),
    createManualOrder: jest.fn(),
    createCashierOrder: jest.fn(),
    cancelPublicOrder: jest.fn(),
    trackPublicOrder: jest.fn(),
    getOrderDetail: jest.fn(),
    getOwnerToken: jest.fn(),
    changeStatus: jest.fn(),
    settleDebt: jest.fn(),
    refundOrder: jest.fn(),
    registerTender: jest.fn(),
    listDebts: jest.fn(),
    getDebtDetail: jest.fn(),
    lookupCustomer: jest.fn(),
    listOrders: jest.fn(),
    getSummary: jest.fn(),
    getTrend: jest.fn(),
  };
  const results = new ResponseFactory();
  const shiftService = {
    getOpenShift: jest.fn().mockResolvedValue({ shift: null }),
  };
  const controller = new OrderController(
    orderService as never,
    shiftService as never,
    results,
  );
  const ordersController = new OrdersController(orderService as never, results);
  return { controller, ordersController, orderService };
}

describe('OrderController', () => {
  it('creates a public order with a message key', async () => {
    const { controller, orderService } = setup();
    orderService.createPublicOrder.mockResolvedValue(
      orderView({ cancelToken: 'tok' }),
    );
    const dto = { items: [], type: 'dine_in' } as never;

    const result = await controller.createPublicOrder('lunch-menu', dto);

    expect(orderService.createPublicOrder).toHaveBeenCalledWith(
      'lunch-menu',
      dto,
    );
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('order.order_created');
  });

  it('cancels a public order with a message key', async () => {
    const { controller, orderService } = setup();
    orderService.cancelPublicOrder.mockResolvedValue(orderView());
    const dto = { orderId, cancelToken: 'tok' } as never;

    const result = await controller.cancelPublicOrder(dto);

    expect(orderService.cancelPublicOrder).toHaveBeenCalledWith(
      orderId,
      'tok',
      undefined,
    );
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('order.order_cancelled');
  });

  it('tracks a public order as plain data', async () => {
    const { controller, orderService } = setup();
    orderService.trackPublicOrder.mockResolvedValue(orderView());

    const result = await controller.trackPublicOrder(
      { id: orderId } as never,
      'tok',
    );

    expect(orderService.trackPublicOrder).toHaveBeenCalledWith(orderId, 'tok');
    expect(result).toBeInstanceOf(DataResult);
    expect(result.data).toMatchObject({ id: orderId });
  });

  it('reads one owned order as plain data', async () => {
    const { controller, orderService } = setup();
    orderService.getOrderDetail.mockResolvedValue(orderView());

    const result = await controller.getOrderById(
      { id: orderId } as never,
      { userId: ownerId } as never,
    );

    expect(orderService.getOrderDetail).toHaveBeenCalledWith(
      ownerId,
      orderId,
      undefined,
    );
    expect(result).toBeInstanceOf(DataResult);
  });

  it('reads the owner token as plain data', async () => {
    const { controller, orderService } = setup();
    orderService.getOwnerToken.mockResolvedValue({ cancelToken: 'tok' });

    const result = await controller.getOwnerToken(
      { id: orderId } as never,
      { userId: ownerId } as never,
    );

    expect(orderService.getOwnerToken).toHaveBeenCalledWith(
      ownerId,
      orderId,
      undefined,
    );
    expect(result).toBeInstanceOf(DataResult);
    expect((result as DataResult<{ cancelToken: string }>).data).toEqual({
      cancelToken: 'tok',
    });
    // No message key on a read: the interceptor envelope carries it.
    expect(result).not.toBeInstanceOf(MessageResult);
  });

  it('derives the owner from an employee caller for the token read', async () => {
    const { controller, orderService } = setup();
    orderService.getOwnerToken.mockResolvedValue({ cancelToken: 'tok' });
    const employeeId = randomUUID();

    await controller.getOwnerToken(
      { id: orderId } as never,
      {
        userId: employeeId,
        ownerId,
        role: 'employee',
      } as never,
    );

    expect(orderService.getOwnerToken).toHaveBeenCalledWith(
      ownerId,
      orderId,
      employeeId,
    );
  });

  it('scopes an employee order read to the token identity', async () => {
    const { controller, orderService } = setup();
    const employeeId = randomUUID();
    orderService.getOrderDetail.mockResolvedValue(orderView());

    await controller.getOrderById(
      { id: orderId } as never,
      { userId: employeeId, ownerId, role: 'employee' } as never,
    );

    expect(orderService.getOrderDetail).toHaveBeenCalledWith(
      ownerId,
      orderId,
      employeeId,
    );
  });

  it('propagates a foreign order token read as 404 with the raw key', async () => {
    const { controller, orderService } = setup();
    orderService.getOwnerToken.mockRejectedValue(
      new NotFoundException('order.order_not_found'),
    );

    const failure = controller.getOwnerToken(
      { id: orderId } as never,
      { userId: ownerId } as never,
    );

    await expect(failure).rejects.toBeInstanceOf(NotFoundException);
    await expect(failure).rejects.toThrow('order.order_not_found');
  });

  it('changes status with a message key and forwards userId first', async () => {
    const { controller, orderService } = setup();
    orderService.changeStatus.mockResolvedValue(orderView());
    const dto = { orderId, to: 'confirmed' } as never;

    const result = await controller.changeStatus(
      dto,
      { userId: ownerId } as never,
      { id: 'req-1' } as never,
    );

    expect(orderService.changeStatus).toHaveBeenCalledWith(
      ownerId,
      orderId,
      'confirmed',
      undefined,
      undefined,
      undefined,
      undefined,
      'req-1',
    );
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('order.status_changed');
  });

  it('forwards the prep estimate to the service (#122)', async () => {
    const { controller, orderService } = setup();
    orderService.changeStatus.mockResolvedValue(orderView());
    const dto = { orderId, to: 'confirmed', etaMinutes: 25 } as never;

    await controller.changeStatus(
      dto,
      { userId: ownerId } as never,
      { id: 'req-2' } as never,
    );

    expect(orderService.changeStatus).toHaveBeenCalledWith(
      ownerId,
      orderId,
      'confirmed',
      undefined,
      undefined,
      undefined,
      25,
      'req-2',
    );
  });

  it('routes an employee create to the cashier flow with the employee id', async () => {
    const { controller, orderService } = setup();
    orderService.createCashierOrder.mockResolvedValue(orderView());
    const dto = { items: [], type: 'takeaway' } as never;
    const employeeId = randomUUID();

    const result = await controller.createManualOrder(dto, {
      userId: employeeId,
      ownerId,
      role: 'employee',
    } as never);

    expect(orderService.createCashierOrder).toHaveBeenCalledWith(
      ownerId,
      employeeId,
      dto,
    );
    expect(orderService.createManualOrder).not.toHaveBeenCalled();
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('order.order_created');
  });

  it('keeps an owner create on the manual flow', async () => {
    const { controller, orderService } = setup();
    orderService.createManualOrder.mockResolvedValue(orderView());
    const dto = { items: [], type: 'takeaway' } as never;

    await controller.createManualOrder(dto, {
      userId: ownerId,
      role: 'user',
    } as never);

    expect(orderService.createManualOrder).toHaveBeenCalledWith(ownerId, dto);
    expect(orderService.createCashierOrder).not.toHaveBeenCalled();
  });

  it('propagates an unknown order as 404 with the raw key', async () => {
    const { controller, orderService } = setup();
    orderService.getOrderDetail.mockRejectedValue(
      new NotFoundException('order.order_not_found'),
    );

    const failure = controller.getOrderById(
      { id: orderId } as never,
      { userId: ownerId } as never,
    );

    await expect(failure).rejects.toBeInstanceOf(NotFoundException);
    await expect(failure).rejects.toThrow('order.order_not_found');
  });

  it('settles a debt with a message key and forwards ownerId first', async () => {
    const { controller, orderService } = setup();
    orderService.settleDebt.mockResolvedValue({
      orderId,
      customerPhone: '09123456789',
      total: 360000,
      paid: 50000,
      balance: 310000,
    });
    const dto = { orderId, amount: 50000 } as never;

    const result = await controller.settleDebt(dto, {
      userId: ownerId,
    } as never);

    expect(orderService.settleDebt).toHaveBeenCalledWith(
      ownerId,
      orderId,
      50000,
      undefined,
      { method: undefined, idempotencyKey: undefined },
    );
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('order.debt_settled');
  });

  it('forwards an optional settle method and idempotency key to the service', async () => {
    const { controller, orderService } = setup();
    orderService.settleDebt.mockResolvedValue({
      orderId,
      customerPhone: '09123456789',
      total: 360000,
      paid: 50000,
      balance: 310000,
      paymentId: randomUUID(),
      method: 'card',
    });

    await controller.settleDebt(
      {
        orderId,
        amount: 50000,
        method: 'card',
        idempotencyKey: 'settle-1',
      } as never,
      { userId: ownerId } as never,
    );

    expect(orderService.settleDebt).toHaveBeenCalledWith(
      ownerId,
      orderId,
      50000,
      undefined,
      { method: 'card', idempotencyKey: 'settle-1' },
    );
  });

  it('derives the owner from an employee caller for the settle', async () => {
    const { controller, orderService } = setup();
    orderService.settleDebt.mockResolvedValue({
      orderId,
      customerPhone: '09123456789',
      total: 360000,
      paid: 360000,
      balance: 0,
    });
    const employeeId = randomUUID();

    await controller.settleDebt(
      { orderId, amount: 1000 } as never,
      {
        userId: employeeId,
        ownerId,
        role: 'employee',
      } as never,
    );

    expect(orderService.settleDebt).toHaveBeenCalledWith(
      ownerId,
      orderId,
      1000,
      employeeId,
      { method: undefined, idempotencyKey: undefined },
    );
  });

  it('propagates a missing debt as 404 with the raw key', async () => {
    const { controller, orderService } = setup();
    orderService.settleDebt.mockRejectedValue(
      new NotFoundException('order.debt_not_found'),
    );

    const failure = controller.settleDebt(
      { orderId, amount: 1000 } as never,
      {
        userId: ownerId,
      } as never,
    );

    await expect(failure).rejects.toBeInstanceOf(NotFoundException);
    await expect(failure).rejects.toThrow('order.debt_not_found');
  });

  it('records a refund with a message key and forwards the caller identity', async () => {
    const { controller, orderService } = setup();
    orderService.refundOrder.mockResolvedValue({
      refundId: randomUUID(),
      orderId,
      amount: 1000,
    });
    const dto = { orderId, amount: 1000, idempotencyKey: 'k-1' } as never;

    const result = await controller.refundOrder(
      dto,
      { userId: ownerId, role: 'user' } as never,
      { id: 'req-9' } as never,
    );

    expect(orderService.refundOrder).toHaveBeenCalledWith(ownerId, dto, {
      employeeId: undefined,
      actorRole: 'user',
      requestId: 'req-9',
    });
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('order.refund_created');
  });

  it('derives the owner and employee id for a cashier refund', async () => {
    const { controller, orderService } = setup();
    const employeeId = randomUUID();
    orderService.refundOrder.mockResolvedValue({ refundId: randomUUID() });
    const dto = { orderId, amount: 1000, idempotencyKey: 'k-2' } as never;

    await controller.refundOrder(
      dto,
      { userId: employeeId, ownerId, role: 'employee' } as never,
      { id: 'req-10' } as never,
    );

    expect(orderService.refundOrder).toHaveBeenCalledWith(ownerId, dto, {
      employeeId,
      actorRole: 'employee',
      requestId: 'req-10',
    });
  });

  it('registers a tender with a message key and forwards the caller identity', async () => {
    const { controller, orderService } = setup();
    orderService.registerTender.mockResolvedValue({
      tender: { id: randomUUID() },
    });
    const dto = {
      orderId,
      method: 'cash',
      amount: 1000,
      idempotencyKey: 'k-1',
    } as never;

    const result = await controller.registerTender(
      dto,
      { userId: ownerId, role: 'user' } as never,
      { id: 'req-11' } as never,
    );

    expect(orderService.registerTender).toHaveBeenCalledWith(ownerId, dto, {
      employeeId: undefined,
      actorRole: 'user',
      requestId: 'req-11',
    });
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('order.tender_registered');
  });

  it('derives the owner and employee id for a cashier tender', async () => {
    const { controller, orderService } = setup();
    const employeeId = randomUUID();
    orderService.registerTender.mockResolvedValue({
      tender: { id: randomUUID() },
    });
    const dto = {
      orderId,
      method: 'card',
      amount: 2000,
      idempotencyKey: 'k-3',
    } as never;

    await controller.registerTender(
      dto,
      { userId: employeeId, ownerId, role: 'employee' } as never,
      { id: 'req-12' } as never,
    );

    expect(orderService.registerTender).toHaveBeenCalledWith(ownerId, dto, {
      employeeId,
      actorRole: 'employee',
      requestId: 'req-12',
    });
  });

  it('lists debts with a message key and forwards the search', async () => {
    const { controller, orderService } = setup();
    orderService.listDebts.mockResolvedValue({ items: [], totals: {} });

    const result = await controller.listDebts(
      { search: '0912' } as never,
      {
        userId: ownerId,
      } as never,
    );

    expect(orderService.listDebts).toHaveBeenCalledWith(
      ownerId,
      { search: '0912' },
      undefined,
      undefined,
      undefined,
    );
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('order.debt_list_fetched');
  });

  it('forwards the employee identity to the debt list', async () => {
    const { controller, orderService } = setup();
    orderService.listDebts.mockResolvedValue({ items: [], totals: {} });
    const employeeId = randomUUID();

    await controller.listDebts(
      {} as never,
      {
        userId: employeeId,
        ownerId,
        role: 'employee',
      } as never,
    );

    // The service pins the read to this employee's registers.
    expect(orderService.listDebts).toHaveBeenCalledWith(
      ownerId,
      {},
      undefined,
      undefined,
      employeeId,
    );
  });

  it('reads one debt with a message key and forwards ownerId first', async () => {
    const { controller, orderService } = setup();
    orderService.getDebtDetail.mockResolvedValue({ debt: {}, order: {} });

    const result = await controller.getDebtDetail(
      orderId as never,
      {
        userId: ownerId,
      } as never,
    );

    expect(orderService.getDebtDetail).toHaveBeenCalledWith(
      ownerId,
      orderId,
      undefined,
    );
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('order.debt_fetched');
  });

  it('forwards the employee identity to the debt detail', async () => {
    const { controller, orderService } = setup();
    orderService.getDebtDetail.mockResolvedValue({ debt: {}, order: {} });
    const employeeId = randomUUID();

    await controller.getDebtDetail(
      orderId as never,
      {
        userId: employeeId,
        ownerId,
        role: 'employee',
      } as never,
    );

    expect(orderService.getDebtDetail).toHaveBeenCalledWith(
      ownerId,
      orderId,
      employeeId,
    );
  });

  it('looks up prior customers as plain data, forwarding the owner tenant', async () => {
    const { controller, orderService } = setup();
    const rows = [{ id: randomUUID(), name: 'علی', phone: '09123456789' }];
    orderService.lookupCustomer.mockResolvedValue(rows);

    const result = await controller.lookupCustomer(
      { search: '0912' } as never,
      { userId: ownerId } as never,
    );

    expect(orderService.lookupCustomer).toHaveBeenCalledWith(ownerId, '0912');
    expect(result).toBeInstanceOf(DataResult);
    expect((result as DataResult<typeof rows>).data).toEqual(rows);
  });

  it('derives the owner tenant for an employee customer lookup', async () => {
    const { controller, orderService } = setup();
    const employeeId = randomUUID();
    orderService.lookupCustomer.mockResolvedValue([]);

    await controller.lookupCustomer(
      { search: 'سارا' } as never,
      { userId: employeeId, ownerId, role: 'employee' } as never,
    );

    expect(orderService.lookupCustomer).toHaveBeenCalledWith(ownerId, 'سارا');
    expect(orderService.lookupCustomer).not.toHaveBeenCalledWith(
      employeeId,
      expect.anything(),
    );
  });
});

describe('OrdersController', () => {
  it('returns the page as data plus pagination meta', async () => {
    const { ordersController, orderService } = setup();
    orderService.listOrders.mockResolvedValue({
      items: [orderView()],
      total: 1,
    });
    const query = { pageNumber: 1, pageSize: 20 } as never;

    const result = await ordersController.listOrders(query, {
      userId: ownerId,
    } as never);

    expect(orderService.listOrders).toHaveBeenCalledWith(
      ownerId,
      query,
      undefined,
    );
    expect(result).toBeInstanceOf(PaginatedResult);
    expect(result).toMatchObject({ page: 1, limit: 20, total: 1 });
  });

  it('scopes an employee order list to the token identity', async () => {
    const { ordersController, orderService } = setup();
    const employeeId = randomUUID();
    orderService.listOrders.mockResolvedValue({ items: [], total: 0 });
    const query = { pageNumber: 1, pageSize: 20 } as never;

    await ordersController.listOrders(query, {
      userId: employeeId,
      ownerId,
      role: 'employee',
    } as never);

    expect(orderService.listOrders).toHaveBeenCalledWith(
      ownerId,
      query,
      employeeId,
    );
  });

  it('returns the summary as plain data', async () => {
    const { ordersController, orderService } = setup();
    orderService.getSummary.mockResolvedValue({
      byStatus: {},
      today: 0,
      active: 0,
    });

    const result = await ordersController.getSummary({
      userId: ownerId,
    } as never);

    expect(orderService.getSummary).toHaveBeenCalledWith(ownerId);
    expect(result).toBeInstanceOf(DataResult);
  });

  it('returns the sales trend as plain data, forwarding the window it was asked for', async () => {
    const { ordersController, orderService } = setup();
    orderService.getTrend.mockResolvedValue({
      days: 30,
      from: '2026-01-01',
      to: '2026-01-30',
      points: [],
      totals: { orders: 0, revenue: 0 },
      previous: { orders: 0, revenue: 0 },
    });
    // The DTO instance, not a plain object: `trendDays` is the getter the
    // controller must forward untouched, never re-defaulted here.
    const query = Object.assign(new TrendOrdersDto(), { days: 30 });

    const result = await ordersController.getTrend(query, {
      userId: ownerId,
    } as never);

    expect(orderService.getTrend).toHaveBeenCalledWith(ownerId, query);
    expect(result).toBeInstanceOf(DataResult);
    expect(
      (result as DataResult<{ days: number; from: string }>).data,
    ).toMatchObject({
      days: 30,
      from: '2026-01-01',
    });
  });
});

describe('online order payment removal', () => {
  it('exposes no payment initiate/verify handlers on controller or service', () => {
    const controllerMethods = Object.getOwnPropertyNames(
      OrderController.prototype,
    );
    const serviceMethods = Object.getOwnPropertyNames(OrderService.prototype);

    expect(controllerMethods).not.toContain('initiateOrderPayment');
    expect(controllerMethods).not.toContain('verifyOrderPayment');
    expect(serviceMethods).not.toContain('initiateOrderPayment');
    expect(serviceMethods).not.toContain('verifyOrderPayment');
  });
});

describe('OrderController capability enforcement (#258)', () => {
  type Handler = (...args: never[]) => unknown;

  const debtReads: Array<[string, Handler]> = [
    ['listDebts', OrderController.prototype.listDebts],
    ['getDebtDetail', OrderController.prototype.getDebtDetail],
  ];
  const debtWrites: Array<[string, Handler]> = [
    ['settleDebt', OrderController.prototype.settleDebt],
  ];
  const orderReads: Array<[string, Handler]> = [
    ['getOrderById', OrderController.prototype.getOrderById],
    ['getOwnerToken', OrderController.prototype.getOwnerToken],
    ['listOrders', OrdersController.prototype.listOrders],
    ['getSummary', OrdersController.prototype.getSummary],
    ['getTrend', OrdersController.prototype.getTrend],
    ['getFeed', OrdersController.prototype.getFeed],
  ];
  const orderWrites: Array<[string, Handler]> = [
    ['createManualOrder', OrderController.prototype.createManualOrder],
    ['changeStatus', OrderController.prototype.changeStatus],
    ['refundOrder', OrderController.prototype.refundOrder],
    ['registerTender', OrderController.prototype.registerTender],
  ];

  function guardsOf(handler: Handler) {
    return (Reflect.getMetadata(GUARDS_METADATA, handler) ?? []) as unknown[];
  }

  function requiredOf(handler: Handler) {
    return Reflect.getMetadata(REQUIRED_CAPABILITIES, handler) as
      | string[]
      | undefined;
  }

  function callerContext(handler: Handler, user: Record<string, unknown>) {
    return {
      getHandler: () => handler,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    } as never;
  }

  it.each(debtReads)('%s requires debts:read', (_, handler: Handler) => {
    const guards = guardsOf(handler);

    expect(requiredOf(handler)).toEqual(['debts:read']);
    expect(guards.indexOf(JwtAuthGuard)).toBeGreaterThanOrEqual(0);
    expect(guards.indexOf(RolesGuard)).toBeGreaterThan(
      guards.indexOf(JwtAuthGuard),
    );
    expect(guards.indexOf(CapabilitiesGuard)).toBeGreaterThan(
      guards.indexOf(RolesGuard),
    );
  });

  it.each(debtWrites)('%s requires debts:write', (_, handler: Handler) => {
    const guards = guardsOf(handler);

    expect(requiredOf(handler)).toEqual(['debts:write']);
    expect(guards.indexOf(CapabilitiesGuard)).toBeGreaterThan(
      guards.indexOf(RolesGuard),
    );
    expect(guards.indexOf(ThrottlerGuard)).toBeGreaterThan(
      guards.indexOf(CapabilitiesGuard),
    );
  });

  it.each(orderReads)('%s requires orders:read', (_, handler: Handler) => {
    const guards = guardsOf(handler);

    expect(requiredOf(handler)).toEqual(['orders:read']);
    expect(guards.indexOf(JwtAuthGuard)).toBeGreaterThanOrEqual(0);
    expect(guards.indexOf(RolesGuard)).toBeGreaterThan(
      guards.indexOf(JwtAuthGuard),
    );
    expect(guards.indexOf(CapabilitiesGuard)).toBeGreaterThan(
      guards.indexOf(RolesGuard),
    );
  });

  it.each(orderWrites)('%s requires orders:write', (_, handler: Handler) => {
    const guards = guardsOf(handler);

    expect(requiredOf(handler)).toEqual(['orders:write']);
    expect(guards.indexOf(RolesGuard)).toBeGreaterThan(
      guards.indexOf(JwtAuthGuard),
    );
    expect(guards.indexOf(CapabilitiesGuard)).toBeGreaterThan(
      guards.indexOf(RolesGuard),
    );
    expect(guards.indexOf(ThrottlerGuard)).toBeGreaterThan(
      guards.indexOf(CapabilitiesGuard),
    );
  });

  it('gates the POS customer lookup on orders:write and throttles it', () => {
    const handler = OrderController.prototype.lookupCustomer;
    const guards = guardsOf(handler);

    expect(requiredOf(handler)).toEqual(['orders:write']);
    expect(guards).toEqual([
      JwtAuthGuard,
      RolesGuard,
      CapabilitiesGuard,
      ThrottlerGuard,
    ]);
  });

  it('denies an employee without debts:read', async () => {
    const { controller, orderService } = setup();
    const handler: Handler = OrderController.prototype.listDebts;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['debts:write'],
    });

    const read = async () => {
      guard.canActivate(ctx);
      return controller.listDebts(
        {} as never,
        { userId: randomUUID(), ownerId, role: 'employee' } as never,
      );
    };

    await expect(read()).rejects.toThrow(ForbiddenException);
    expect(orderService.listDebts).not.toHaveBeenCalled();
  });

  it('denies an employee without debts:write', async () => {
    const { controller, orderService } = setup();
    const handler: Handler = OrderController.prototype.settleDebt;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['debts:read'],
    });

    const settle = async () => {
      guard.canActivate(ctx);
      return controller.settleDebt(
        { orderId, amount: 1000 } as never,
        { userId: randomUUID(), ownerId, role: 'employee' } as never,
      );
    };

    await expect(settle()).rejects.toThrow(ForbiddenException);
    expect(orderService.settleDebt).not.toHaveBeenCalled();
  });

  it('admits an employee holding debts:read', async () => {
    const { controller, orderService } = setup();
    const employeeId = randomUUID();
    const handler: Handler = OrderController.prototype.listDebts;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['debts:read'],
    });
    orderService.listDebts.mockResolvedValue({ items: [], totals: {} });

    expect(guard.canActivate(ctx)).toBe(true);
    await controller.listDebts(
      {} as never,
      { userId: employeeId, ownerId, role: 'employee' } as never,
    );

    // The capability never replaces the register scope: the service still
    // receives the employee identity and pins the read to its registers.
    expect(orderService.listDebts).toHaveBeenCalledWith(
      ownerId,
      {},
      undefined,
      undefined,
      employeeId,
    );
  });

  it('admits an employee holding debts:write', async () => {
    const { controller, orderService } = setup();
    const employeeId = randomUUID();
    const handler: Handler = OrderController.prototype.settleDebt;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['debts:write'],
    });
    orderService.settleDebt.mockResolvedValue({ balance: 0 });

    expect(guard.canActivate(ctx)).toBe(true);
    await controller.settleDebt(
      { orderId, amount: 1000 } as never,
      { userId: employeeId, ownerId, role: 'employee' } as never,
    );

    expect(orderService.settleDebt).toHaveBeenCalledWith(
      ownerId,
      orderId,
      1000,
      employeeId,
      { method: undefined, idempotencyKey: undefined },
    );
  });

  it('denies an employee without orders:read', async () => {
    const { controller, orderService } = setup();
    const handler: Handler = OrderController.prototype.getOrderById;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['orders:write'],
    });

    const read = async () => {
      guard.canActivate(ctx);
      return controller.getOrderById(
        { id: orderId } as never,
        { userId: randomUUID(), ownerId, role: 'employee' } as never,
      );
    };

    await expect(read()).rejects.toThrow(ForbiddenException);
    expect(orderService.getOrderDetail).not.toHaveBeenCalled();
  });

  it('denies an employee without orders:write', async () => {
    const { controller, orderService } = setup();
    const handler: Handler = OrderController.prototype.createManualOrder;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['orders:read'],
    });
    const dto = { items: [], type: 'takeaway' } as never;

    const create = async () => {
      guard.canActivate(ctx);
      return controller.createManualOrder(dto, {
        userId: randomUUID(),
        ownerId,
        role: 'employee',
      } as never);
    };

    await expect(create()).rejects.toThrow(ForbiddenException);
    expect(orderService.createCashierOrder).not.toHaveBeenCalled();
    expect(orderService.createManualOrder).not.toHaveBeenCalled();
  });

  it('denies a refund without orders:write and writes nothing', async () => {
    const { controller, orderService } = setup();
    const handler: Handler = OrderController.prototype.refundOrder;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['orders:read'],
    });
    const dto = { orderId, amount: 1000, idempotencyKey: 'k' } as never;
    const user = {
      userId: randomUUID(),
      ownerId,
      role: 'employee',
    } as never;
    const request = { id: 'req-1' } as never;

    const refund = async () => {
      guard.canActivate(ctx);
      return controller.refundOrder(dto, user, request);
    };

    await expect(refund()).rejects.toThrow(ForbiddenException);
    expect(orderService.refundOrder).not.toHaveBeenCalled();
  });

  it('denies a tender without orders:write and writes nothing', async () => {
    const { controller, orderService } = setup();
    const handler: Handler = OrderController.prototype.registerTender;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['orders:read'],
    });
    const dto = {
      orderId,
      method: 'cash',
      amount: 1000,
      idempotencyKey: 'k',
    } as never;
    const user = {
      userId: randomUUID(),
      ownerId,
      role: 'employee',
    } as never;
    const request = { id: 'req-1' } as never;

    const tender = async () => {
      guard.canActivate(ctx);
      return controller.registerTender(dto, user, request);
    };

    await expect(tender()).rejects.toThrow(ForbiddenException);
    expect(orderService.registerTender).not.toHaveBeenCalled();
  });

  it('admits an employee holding orders:read', async () => {
    const { controller, orderService } = setup();
    const employeeId = randomUUID();
    const handler: Handler = OrderController.prototype.getOrderById;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['orders:read'],
    });
    orderService.getOrderDetail.mockResolvedValue(orderView());

    expect(guard.canActivate(ctx)).toBe(true);
    await controller.getOrderById(
      { id: orderId } as never,
      { userId: employeeId, ownerId, role: 'employee' } as never,
    );

    // Register scoping still comes from the token identity, never the query.
    expect(orderService.getOrderDetail).toHaveBeenCalledWith(
      ownerId,
      orderId,
      employeeId,
    );
  });

  it('admits an employee holding orders:write', async () => {
    const { controller, orderService } = setup();
    const employeeId = randomUUID();
    const handler: Handler = OrderController.prototype.createManualOrder;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['orders:write'],
    });
    orderService.createCashierOrder.mockResolvedValue(orderView());
    const dto = { items: [], type: 'takeaway' } as never;

    expect(guard.canActivate(ctx)).toBe(true);
    await controller.createManualOrder(dto, {
      userId: employeeId,
      ownerId,
      role: 'employee',
    } as never);

    // The capability never replaces the cashier register flow.
    expect(orderService.createCashierOrder).toHaveBeenCalledWith(
      ownerId,
      employeeId,
      dto,
    );
    expect(orderService.createManualOrder).not.toHaveBeenCalled();
  });

  it('denies an employee without orders:write for the customer lookup', async () => {
    const { controller, orderService } = setup();
    const handler: Handler = OrderController.prototype.lookupCustomer;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['orders:read'],
    });

    const lookup = async () => {
      guard.canActivate(ctx);
      return controller.lookupCustomer(
        { search: '0912' } as never,
        { userId: randomUUID(), ownerId, role: 'employee' } as never,
      );
    };

    await expect(lookup()).rejects.toThrow(ForbiddenException);
    expect(orderService.lookupCustomer).not.toHaveBeenCalled();
  });

  it('admits an employee holding orders:write for the customer lookup', async () => {
    const { controller, orderService } = setup();
    const employeeId = randomUUID();
    const handler: Handler = OrderController.prototype.lookupCustomer;
    const guard = new CapabilitiesGuard(new Reflector());
    const ctx = callerContext(handler, {
      role: 'employee',
      capabilities: ['orders:write'],
    });
    orderService.lookupCustomer.mockResolvedValue([]);

    expect(guard.canActivate(ctx)).toBe(true);
    await controller.lookupCustomer(
      { search: '0912' } as never,
      { userId: employeeId, ownerId, role: 'employee' } as never,
    );

    expect(orderService.lookupCustomer).toHaveBeenCalledWith(ownerId, '0912');
  });

  it('leaves the owner and admin unlimited', () => {
    const guard = new CapabilitiesGuard(new Reflector());
    const handlers: Handler[] = [
      OrderController.prototype.listDebts,
      OrderController.prototype.createManualOrder,
      OrderController.prototype.lookupCustomer,
      OrdersController.prototype.listOrders,
    ];

    for (const handler of handlers) {
      expect(guard.canActivate(callerContext(handler, { role: 'user' }))).toBe(
        true,
      );
      expect(guard.canActivate(callerContext(handler, { role: 'admin' }))).toBe(
        true,
      );
    }
  });
});
