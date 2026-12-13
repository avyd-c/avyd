import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { OrderController } from './order.controller';
import { OrdersController } from './orders.controller';
import { ResponseFactory } from 'src/common/response/response.factory';
import {
  DataResult,
  MessageResult,
  PaginatedResult,
} from 'src/common/response/result';
import { TrendOrdersDto } from '../dto/trend-orders.dto';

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
    listDebts: jest.fn(),
    getDebtDetail: jest.fn(),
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
    );
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('order.debt_settled');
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
