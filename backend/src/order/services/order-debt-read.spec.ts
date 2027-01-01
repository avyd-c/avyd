import { BadRequestException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { OrderService } from './order.service';

function setup() {
  const orderRepository = {
    findById: jest.fn(),
    findOwnedById: jest.fn(),
    findDebtByOrderId: jest.fn(),
    listDebts: jest.fn(),
    incrementDebtPaid: jest.fn(),
    findDebtPaymentByKey: jest.fn().mockResolvedValue(null),
    createDebtPayment: jest.fn(),
    listDebtPayments: jest.fn().mockResolvedValue([]),
  };
  const customerService = {
    requireOwned: jest.fn(),
    resolveOrCreateByPhone: jest.fn(),
    linkDebtsByPhone: jest.fn(),
    list: jest.fn(),
  };
  const service = new OrderService(
    orderRepository as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { assertFeatureAllowed: jest.fn() } as never,
    {} as never,
    {
      $transaction: jest.fn((fn: (tx: unknown) => unknown) => fn({})),
    } as never,
    customerService as never,
    { record: jest.fn() } as never,
    // #277: these tests read debts, never create an order.
    { resolveOrderTable: jest.fn() } as never,
    // #322: these tests read debts, never complete an order; #549: they
    // never cancel one either, so no redemption is restored.
    {
      earnForCompletedOrder: jest.fn(),
      restoreRedemption: jest.fn(),
    } as never,
  );
  return { service, orderRepository, customerService };
}

const ownerId = randomUUID();
const orderA = randomUUID();
const orderB = randomUUID();

function debtRow(orderId: string, phone: string, total: number, paid: number) {
  return {
    id: randomUUID(),
    userId: ownerId,
    orderId,
    customerId: null as string | null,
    customerPhone: phone,
    total,
    paid,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

function orderRow(orderId: string, overrides: Record<string, unknown> = {}) {
  return {
    id: orderId,
    userId: ownerId,
    menuId: randomUUID(),
    orderNumber: 'A-1001',
    type: 'dine_in',
    table: '',
    customerName: 'رضا',
    customerPhone: '09120000000',
    lang: 'fa',
    items: [],
    subtotal: 100,
    discount: 0,
    total: 100,
    status: 'confirmed',
    statusHistory: [
      {
        from: 'pending',
        to: 'confirmed',
        at: new Date(),
        by: ownerId,
        note: '',
      },
    ],
    stockDebit: [],
    notes: '',
    source: 'pos',
    cancelReason: '',
    ...overrides,
  };
}

describe('OrderService debt read (#153)', () => {
  it('computes balance as total minus paid and searches by phone and name', async () => {
    const ctx = setup();
    const debts = [
      {
        ...debtRow(orderA, '09120000001', 100, 30),
        order: orderRow(orderA, {
          customerName: 'رضا',
          customerPhone: '09120000001',
          orderNumber: 'A-1001',
        }),
      },
      {
        ...debtRow(orderB, '09120000002', 50, 50),
        order: orderRow(orderB, {
          customerName: 'سارا',
          customerPhone: '09120000002',
          orderNumber: 'A-1002',
        }),
      },
    ];
    ctx.orderRepository.listDebts.mockImplementation(
      (_ownerId: string, opts?: { search?: string }) => {
        const q = opts?.search?.trim().toLowerCase();
        const filtered = q
          ? debts.filter((d) => {
              const phone = String(d.customerPhone).toLowerCase();
              const name = String(d.order.customerName).toLowerCase();
              const num = String(d.order.orderNumber).toLowerCase();
              return phone.includes(q) || name.includes(q) || num.includes(q);
            })
          : debts;
        return Promise.resolve({
          debts: filtered,
          total: filtered.length,
          totals: { count: 2, total: 150, paid: 80, balance: 70 },
        });
      },
    );

    const all = await ctx.service.listDebts(ownerId);
    expect(all.items).toHaveLength(2);
    expect(all.items[0].balance).toBe(70);
    expect(all.totals).toEqual({ count: 2, total: 150, paid: 80, balance: 70 });

    const byPhone = await ctx.service.listDebts(ownerId, '000001');
    expect(byPhone.items).toHaveLength(1);
    expect(byPhone.items[0].customerPhone).toBe('09120000001');

    const byName = await ctx.service.listDebts(ownerId, 'سارا');
    expect(byName.items).toHaveLength(1);
    expect(byName.items[0].customerPhone).toBe('09120000002');
  });

  it('returns debt detail with the order history, a computed balance and the payment ledger', async () => {
    const ctx = setup();
    const debt = debtRow(orderA, '09120000001', 100, 40);
    ctx.orderRepository.findDebtByOrderId.mockResolvedValue(debt);
    ctx.orderRepository.findOwnedById.mockResolvedValue(
      orderRow(orderA, { customerName: 'رضا', total: 100 }),
    );
    const firstAt = new Date('2026-01-01T10:00:00.000Z');
    const secondAt = new Date('2026-01-02T10:00:00.000Z');
    const firstId = randomUUID();
    const secondId = randomUUID();
    ctx.orderRepository.listDebtPayments.mockResolvedValue([
      {
        id: firstId,
        amount: 25,
        method: 'cash',
        paidAfter: 25,
        balanceAfter: 75,
        createdAt: firstAt,
        actorId: ownerId,
      },
      {
        id: secondId,
        amount: 15,
        method: null,
        paidAfter: 40,
        balanceAfter: 60,
        createdAt: secondAt,
        actorId: null,
      },
    ]);

    const res = await ctx.service.getDebtDetail(ownerId, orderA);
    expect(res.debt.balance).toBe(60);
    expect(res.order.customerName).toBe('رضا');
    expect(Array.isArray(res.history)).toBe(true);
    expect(res.history).toHaveLength(1);
    // The ledger rides along oldest-first; the legacy keys above are untouched.
    expect(ctx.orderRepository.listDebtPayments).toHaveBeenCalledWith(
      ownerId,
      debt.id,
    );
    expect(res.payments).toEqual([
      {
        id: firstId,
        amount: 25,
        method: 'cash',
        paidAfter: 25,
        balanceAfter: 75,
        createdAt: firstAt,
        actorId: ownerId,
      },
      {
        id: secondId,
        amount: 15,
        method: null,
        paidAfter: 40,
        balanceAfter: 60,
        createdAt: secondAt,
        actorId: null,
      },
    ]);
    // The order read is owner-scoped: the foreign id is part of the `where`
    // instead of a read followed by a comparison.
    expect(ctx.orderRepository.findOwnedById).toHaveBeenCalledWith(
      ownerId,
      orderA,
    );
  });

  it('reports a foreign debt row as not found', async () => {
    const ctx = setup();
    ctx.orderRepository.findDebtByOrderId.mockResolvedValue({
      ...debtRow(orderA, '09120000001', 100, 0),
      userId: randomUUID(),
    });

    const err = await ctx.service
      .getDebtDetail(ownerId, orderA)
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(NotFoundException);
    expect((err as NotFoundException).message).toBe('order.debt_not_found');
    expect(ctx.orderRepository.findOwnedById).not.toHaveBeenCalled();
  });

  it('omits a cancelled order from the ledger items and totals (#198)', async () => {
    const ctx = setup();
    ctx.orderRepository.listDebts.mockResolvedValue({
      debts: [
        { ...debtRow(orderB, '09120000002', 50, 20), order: orderRow(orderB) },
      ],
      total: 1,
      totals: { count: 1, total: 50, paid: 20, balance: 30 },
    });

    const res = await ctx.service.listDebts(ownerId);

    expect(res.items).toHaveLength(1);
    expect(res.items[0].orderId).toBe(orderB);
    expect(res.totals).toEqual({ count: 1, total: 50, paid: 20, balance: 30 });
  });

  it('reports the detail of a cancelled order as not found (#198)', async () => {
    const ctx = setup();
    ctx.orderRepository.findDebtByOrderId.mockResolvedValue(
      debtRow(orderA, '09120000001', 1200000, 0),
    );
    ctx.orderRepository.findOwnedById.mockResolvedValue(
      orderRow(orderA, { status: 'cancelled' }),
    );

    const err = await ctx.service
      .getDebtDetail(ownerId, orderA)
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(NotFoundException);
    expect((err as NotFoundException).message).toBe('order.debt_not_found');
  });

  it('forwards one customer by id only (never the resolved phone) and the status filter', async () => {
    const ctx = setup();
    const customerId = randomUUID();
    ctx.customerService.requireOwned.mockResolvedValue({
      id: customerId,
      phone: '09120000001',
    });
    ctx.orderRepository.listDebts.mockResolvedValue({
      debts: [
        {
          ...debtRow(orderA, '09120000001', 100, 30),
          customerId,
          order: orderRow(orderA, { createdAt: new Date() }),
        },
      ],
      total: 1,
      totals: {
        count: 1,
        total: 100,
        paid: 30,
        balance: 70,
        openCount: 1,
        debtorsCount: 1,
        unlinkedOpenCount: 0,
        unlinkedDebtorsCount: 0,
      },
    });

    const res = await ctx.service.listDebts(ownerId, {
      customerId,
      status: 'open',
    });

    expect(ctx.customerService.requireOwned).toHaveBeenCalledWith(
      ownerId,
      customerId,
    );
    expect(ctx.orderRepository.listDebts).toHaveBeenCalledWith(
      ownerId,
      expect.objectContaining({
        customerId,
        status: 'open',
      }),
    );
    // Id-only matching: the phone the customer row carries never reaches the
    // repository, so a legacy phone-only row cannot leak into this ledger.
    const opts = (
      ctx.orderRepository.listDebts.mock.calls[0] as unknown as unknown[]
    )[1] as Record<string, unknown>;
    expect(opts).not.toHaveProperty('customerPhone');
    expect(res.items[0].customerId).toBe(customerId);
    expect(res.items[0].createdAt).toBeInstanceOf(Date);
    expect(res.totals.openCount).toBe(1);
    expect(res.totals.debtorsCount).toBe(1);
    expect(res.totals.unlinkedOpenCount).toBe(0);
    expect(res.totals.unlinkedDebtorsCount).toBe(0);
  });

  it('reports a foreign customer id as not found before reading debts', async () => {
    const ctx = setup();
    ctx.customerService.requireOwned.mockRejectedValue(
      new NotFoundException('customer.customer_not_found'),
    );

    const err = await ctx.service
      .listDebts(ownerId, { customerId: randomUUID() })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(NotFoundException);
    expect((err as NotFoundException).message).toBe(
      'customer.customer_not_found',
    );
    expect(ctx.orderRepository.listDebts).not.toHaveBeenCalled();
  });

  it('refuses to settle a cancelled order and writes nothing (#198)', async () => {
    const ctx = setup();
    ctx.orderRepository.findDebtByOrderId.mockResolvedValue(
      debtRow(orderA, '09120000001', 1200000, 0),
    );
    ctx.orderRepository.findById.mockResolvedValue(
      orderRow(orderA, { status: 'cancelled' }),
    );

    const err = await ctx.service
      .settleDebt(ownerId, orderA, 100000)
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(BadRequestException);
    expect((err as BadRequestException).message).toBe('order.debt_voided');
    expect(ctx.orderRepository.incrementDebtPaid).not.toHaveBeenCalled();
    expect(ctx.orderRepository.createDebtPayment).not.toHaveBeenCalled();
  });
});
