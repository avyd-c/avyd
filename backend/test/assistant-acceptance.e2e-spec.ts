/**
 * Acceptance scenarios of the product سند §۸ against a real PostgreSQL 16,
 * web scope only (backend + web semantics; mobile is out of this release).
 *
 * Run by the lead against a throwaway database with `DATABASE_URL` set and
 * `prisma migrate deploy` applied. The vendor model is stubbed at `fetch`
 * (the same seam the unit specs use); every domain service, repository and
 * table behind the assistant is real, so tenant isolation, panel-number
 * equality, preview→confirm, stale refusal, replay idempotency and the
 * kill-switch are proven on stored rows, not mocks.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { randomUUID } from 'crypto';
import { PrismaClient } from '../src/generated/prisma/client';
import { AuditRepository } from '../src/audit/services/audit.repository';
import { AuditService } from '../src/audit/services/audit.service';
import { AssistantConversationService } from '../src/assistant/services/assistant-conversation.service';
import { AssistantService } from '../src/assistant/services/assistant.service';
import {
  ASSISTANT_SYSTEM_PROMPT,
  ASSISTANT_UPSTREAM_TOOLS,
} from '../src/assistant/services/assistant-tools';
import { ASSISTANT_TOOLS } from '../src/assistant/dto/execute-assistant.dto';
import { CashRegisterService } from '../src/employee/services/cash-register.service';
import { ShiftService } from '../src/employee/services/shift.service';
import { InventoryService } from '../src/inventory/services/inventory.service';
import { RecipeService } from '../src/inventory/services/recipe.service';
import { CategoryRepository } from '../src/menu/services/category.repository';
import { ItemRepository } from '../src/menu/services/item.repository';
import { MenuRepository } from '../src/menu/services/menu.repository';
import { MenuService } from '../src/menu/services/menu.service';
import { CustomerRepository } from '../src/customer/services/customer.repository';
import { CustomerService } from '../src/customer/services/customer.service';
import { OrderRepository } from '../src/order/services/order.repository';
import { OrderService } from '../src/order/services/order.service';
import { ReportsRepository } from '../src/reports/reports.repository';
import { ReportsService } from '../src/reports/reports.service';
import { ReservationRepository } from '../src/table/services/reservation.repository';
import { ReservationService } from '../src/table/services/reservation.service';
import { TableRepository } from '../src/table/services/table.repository';
import { TableService } from '../src/table/services/table.service';

function toolReply(name: string, args: unknown) {
  return {
    model: 'gapgpt-agent',
    choices: [
      {
        message: {
          role: 'assistant',
          content: '',
          tool_calls: [
            {
              id: 'c1',
              type: 'function',
              function: { name, arguments: JSON.stringify(args) },
            },
          ],
        },
      },
    ],
    usage: { prompt_tokens: 12, completion_tokens: 5, total_tokens: 17 },
  };
}

function proseReply(text: string) {
  return {
    model: 'gapgpt-agent',
    choices: [{ message: { role: 'assistant', content: text } }],
    usage: { prompt_tokens: 9, completion_tokens: 3, total_tokens: 12 },
  };
}

function jsonReply(body: unknown) {
  return {
    ok: true,
    status: 200,
    json: () => Promise.resolve(body),
  };
}

describe('assistant acceptance (سند §۸, web scope, real database)', () => {
  let prisma: PrismaClient;
  let assistant: AssistantService;
  let reports: ReportsService;
  let shifts: ShiftService;
  let registers: CashRegisterService;
  let ownerA: string;
  let ownerB: string;
  let itemA: string;
  let menuA: string;
  let fetchMock: jest.Mock;
  let previousFetch: typeof fetch;
  const env: Record<string, string> = {
    AI_BASE_URL: 'https://api.example.test/v1',
    AI_API_KEY: 'sk-test',
    AI_MODEL: 'gapgpt-agent',
    AI_TIMEOUT_MS: '30000',
  };

  const phone = () =>
    `09${String(Math.floor(Math.random() * 1_000_000_000)).padStart(9, '0')}`;

  async function makeOwner(): Promise<string> {
    const user = await prisma.user.create({
      data: {
        phonenumber: phone(),
        role: 'user',
        businessName: 'کافه آزمایشی',
      },
      select: { id: true },
    });
    return user.id;
  }

  async function makeMenuWithItem(
    owner: string,
    price: number,
  ): Promise<{ menuId: string; itemId: string; categoryId: string }> {
    const menu = await prisma.menu.create({
      data: {
        userId: owner,
        name: 'منو',
        slug: randomUUID(),
        categories: {
          create: {
            name: 'نوشیدنی‌ها',
            items: { create: { name: 'برگر', price, available: true } },
          },
        },
      },
      select: {
        id: true,
        categories: {
          select: {
            id: true,
            items: { select: { id: true } },
          },
        },
      },
    });
    return {
      menuId: menu.id,
      categoryId: menu.categories[0].id,
      itemId: menu.categories[0].items[0].id,
    };
  }

  async function ask(
    owner: string,
    prompt: string,
    tool: string,
    args: Record<string, unknown>,
  ) {
    fetchMock
      .mockResolvedValueOnce(jsonReply(toolReply(tool, args)))
      .mockResolvedValue(jsonReply(proseReply('تمام است.')));
    return assistant.message(owner, { prompt } as never);
  }

  async function priceOf(id: string): Promise<number> {
    const row = await prisma.item.findUnique({
      where: { id },
      select: { price: true },
    });
    if (!row) throw new Error('fixture item disappeared');
    return row.price;
  }

  async function makeOpenOwnerShift(owner: string): Promise<string> {
    const created = await registers.create(owner, {
      name: `صندوق ${randomUUID()}`,
    });
    const register = created.cashRegister as unknown as Record<string, unknown>;
    const registerId = String(register._id ?? register.id);
    const opened = await shifts.clockIn(owner, null, registerId, 0);
    const shift = opened.shift as unknown as Record<string, unknown>;
    return String(shift._id ?? shift.id);
  }

  beforeAll(async () => {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is required for this e2e spec');
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: url }),
    });

    const planLimits = {
      assertCanCreate: jest.fn().mockResolvedValue(undefined),
      assertFeatureAllowed: jest.fn().mockResolvedValue(undefined),
      isFeatureAllowed: jest.fn().mockResolvedValue(true),
      consumeAiQuota: jest.fn().mockResolvedValue(undefined),
      refundAiQuota: jest.fn().mockResolvedValue(undefined),
      resolvePlan: jest.fn().mockResolvedValue({
        limits: {
          orders: true,
          inventory: true,
          receipts: true,
          ai: true,
          loyalty: true,
          aiRequestsPerMonth: null,
        },
      }),
      usageFor: jest.fn().mockResolvedValue({ aiRequestsThisMonth: 0 }),
    };
    const auditService = new AuditService(new AuditRepository(prisma as never));
    const items = new ItemRepository(prisma as never, {} as never);
    const categories = new CategoryRepository(
      prisma as never,
      items as never,
      {} as never,
    );
    const menus = new MenuRepository(
      prisma as never,
      categories as never,
      {} as never,
    );
    const inventory = new InventoryService(
      prisma as never,
      planLimits as never,
      auditService,
    );
    const recipe = new RecipeService(
      prisma as never,
      items as never,
      inventory as never,
    );
    const menuService = new MenuService(
      menus as never,
      categories as never,
      items as never,
      { translate: jest.fn() } as never,
      planLimits as never,
      {} as never,
      prisma as never,
      undefined as never,
      recipe as never,
    );
    shifts = new ShiftService(prisma as never);
    registers = new CashRegisterService(prisma as never, planLimits as never);
    const tableService = new TableService(
      new TableRepository(prisma as never),
      auditService,
      prisma as never,
    );
    const reservationService = new ReservationService(
      new ReservationRepository(prisma as never),
      auditService,
      prisma as never,
    );
    const orderService = new OrderService(
      new OrderRepository(prisma as never),
      menus as never,
      items as never,
      recipe as never,
      inventory as never,
      {} as never,
      {} as never,
      {} as never,
      planLimits as never,
      shifts as never,
      prisma as never,
      new CustomerService(new CustomerRepository(prisma as never)),
      auditService,
      tableService as never,
      {} as never,
      undefined as never,
    );
    reports = new ReportsService(
      orderService as never,
      inventory as never,
      shifts as never,
      prisma as never,
      {} as never,
      menus as never,
      new ReportsRepository(prisma as never),
      planLimits as never,
    );
    const conversations = new AssistantConversationService(prisma as never);
    assistant = new AssistantService(
      { get: (key: string) => env[key] } as never,
      { t: (key: string) => key } as never,
      orderService as never,
      inventory as never,
      items as never,
      menus as never,
      planLimits as never,
      conversations as never,
      menuService as never,
      recipe as never,
      undefined as never,
      auditService as never,
      reports as never,
      undefined as never,
      tableService as never,
      reservationService as never,
      undefined as never,
      registers as never,
      shifts as never,
      undefined as never,
      undefined as never,
      undefined as never,
      undefined as never,
      undefined as never,
      undefined as never,
    );

    fetchMock = jest.fn();
    previousFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    jest
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(new AbortController().signal);

    ownerA = await makeOwner();
    ownerB = await makeOwner();
    const seeded = await makeMenuWithItem(ownerA, 100000);
    menuA = seeded.menuId;
    itemA = seeded.itemId;
    await makeMenuWithItem(ownerB, 777000);

    // Panel orders for owner A today: the dashboard trend sum is 250,000.
    for (const [orderNumber, total] of [
      ['A-1001', 200000],
      ['A-1002', 50000],
    ] as const) {
      await prisma.order.create({
        data: {
          userId: ownerA,
          menuId: menuA,
          orderNumber,
          type: 'dine_in',
          customerName: 'علی',
          customerPhone: '',
          cancelToken: randomUUID(),
          status: 'completed',
          subtotal: total,
          total,
        },
      });
    }
  });

  afterAll(async () => {
    globalThis.fetch = previousFetch;
    jest.restoreAllMocks();
    if (prisma) {
      const ids = [ownerA, ownerB].filter((id): id is string => !!id);
      if (ids.length) {
        await prisma.auditLog.deleteMany({ where: { actorId: { in: ids } } });
        await prisma.user.deleteMany({ where: { id: { in: ids } } });
      }
      await prisma.$disconnect();
    }
  });

  it('matches the panel number for the same window, per tenant (تطبیق با پنل + جداسازی)', async () => {
    const overview = await reports.getOverview(ownerA, {
      include: ['sales'],
    });
    const panelRevenue = (overview.sales?.trend.points ?? []).reduce(
      (sum, point) => sum + point.revenue,
      0,
    );
    expect(panelRevenue).toBe(250000);

    const replyA = await ask(ownerA, 'گزارش فروش بده', 'sales_report', {
      days: 7,
    });
    expect(replyA.report?.metrics[0].value).toBe('250,000');

    const replyB = await ask(ownerB, 'گزارش فروش بده', 'sales_report', {
      days: 7,
    });
    expect(replyB.report?.metrics[0].value).toBe('0');
  });

  it('finds only the owner’s own menu items (جداسازی مجموعه‌ها)', async () => {
    const foundA = await ask(
      ownerA,
      'آیتم برگر را پیدا کن',
      'find_menu_items',
      {
        query: 'برگر',
      },
    );
    expect(foundA.report?.metrics[0].value).toBe('1');

    const foundB = await ask(
      ownerB,
      'آیتم برگر را پیدا کن',
      'find_menu_items',
      {
        query: 'برگر',
      },
    );
    // B seeds its own «برگر» too: exactly one, priced with B's number.
    expect(foundB.report?.metrics[0].value).toBe('1');
    expect(foundB.report?.rows?.[0].value).toContain('777,000');
    expect(foundB.report?.rows?.[0].value).not.toContain('100,000');
  });

  it('changes nothing before confirmation, applies once, and replays without a second write', async () => {
    const draft = await ask(
      ownerA,
      'قیمت برگر را ده درصد بالا ببر',
      'price_update',
      { itemIds: [itemA], percent: 10, direction: 'increase' },
    );
    expect(draft.action?.tool).toBe('price_update');
    expect(await priceOf(itemA)).toBe(100000);

    const dto = {
      tool: 'price_update',
      args: draft.action?.args,
      confirmation: true,
      conversationId: draft.conversationId,
      actionId: draft.action?.actionId,
    };
    const executed = await assistant.execute(ownerA, dto as never);
    expect(executed.ok).toBe(true);
    expect(await priceOf(itemA)).toBe(110000);

    const replayed = await assistant.execute(ownerA, dto as never);
    expect(replayed.replayed).toBe(true);
    // A second 10% would have made it 121,000: replay wrote nothing.
    expect(await priceOf(itemA)).toBe(110000);
    expect(replayed.auditId).toBeUndefined();
  });

  it('refuses another tenant’s item at propose time and writes nothing', async () => {
    await expect(
      ask(ownerB, 'قیمت برگر را بالا ببر', 'price_update', {
        itemIds: [itemA],
        percent: 10,
        direction: 'increase',
      }),
    ).rejects.toThrow('menu.item_not_found');
    expect(await priceOf(itemA)).toBe(110000);
  });

  it('rejects a stale shift close after the shift was settled elsewhere (§۶.۲)', async () => {
    const shiftId = await makeOpenOwnerShift(ownerA);
    const draft = await ask(ownerA, 'شیفت را ببند', 'shift_end', {
      closingCash: 5000,
    });
    expect(draft.action?.tool).toBe('shift_end');

    // The shift is closed from the panel meanwhile: the preview is stale.
    await shifts.clockOut(ownerA, shiftId, null, 0);

    await expect(
      assistant.execute(ownerA, {
        tool: 'shift_end',
        args: draft.action?.args,
        confirmation: true,
        conversationId: draft.conversationId,
        actionId: draft.action?.actionId,
        confirmationText: draft.action?.confirmationText,
      } as never),
    ).rejects.toThrow('assistant.proposal_stale');
  });

  it('closes the owner shift once on confirmation and replays safely', async () => {
    const shiftId = await makeOpenOwnerShift(ownerA);
    const draft = await ask(ownerA, 'شیفت را ببند', 'shift_end', {
      closingCash: 5000,
    });

    const dto = {
      tool: 'shift_end',
      args: draft.action?.args,
      confirmation: true,
      conversationId: draft.conversationId,
      actionId: draft.action?.actionId,
      confirmationText: draft.action?.confirmationText,
    };
    const executed = await assistant.execute(ownerA, dto as never);
    expect(executed.ok).toBe(true);
    const stored = await prisma.shift.findUnique({
      where: { id: shiftId },
      select: { status: true },
    });
    expect(stored?.status).toBe('closed');

    const replayed = await assistant.execute(ownerA, dto as never);
    expect(replayed.replayed).toBe(true);
  });

  it('stops a disabled tool at execute in this environment (کلید توقف)', async () => {
    const draft = await ask(
      ownerA,
      'قیمت برگر را پنج درصد بالا ببر',
      'price_update',
      { itemIds: [itemA], percent: 5, direction: 'increase' },
    );
    const before = await priceOf(itemA);
    env.ASSISTANT_DISABLED_TOOLS = 'price_update';
    try {
      await expect(
        assistant.execute(ownerA, {
          tool: 'price_update',
          args: draft.action?.args,
          confirmation: true,
          conversationId: draft.conversationId,
          actionId: draft.action?.actionId,
        } as never),
      ).rejects.toThrow('assistant.tool_disabled');
      expect(await priceOf(itemA)).toBe(before);
    } finally {
      delete env.ASSISTANT_DISABLED_TOOLS;
    }
  });

  it('offers no cancel/refund/send execution and points sensitive work at the panel (§۶.۴/§۶.۵)', async () => {
    const names = [...ASSISTANT_TOOLS];
    expect(names.some((name) => /cancel|refund|send|delete/.test(name))).toBe(
      false,
    );
    const orderStatus = ASSISTANT_UPSTREAM_TOOLS.find(
      (tool) => tool.function.name === 'order_status',
    );
    const statusEnum = (
      orderStatus?.function.parameters.properties as Record<
        string,
        { enum?: string[] }
      >
    ).status?.enum;
    expect(statusEnum).not.toContain('cancelled');

    await expect(
      assistant.execute(ownerA, {
        tool: 'order_cancel',
        args: { orderId: randomUUID() },
        confirmation: true,
        conversationId: randomUUID(),
        actionId: randomUUID(),
      } as never),
    ).rejects.toThrow('assistant.invalid_tool');

    expect(ASSISTANT_SYSTEM_PROMPT).toContain('official page in Avid');
    expect(ASSISTANT_SYSTEM_PROMPT).toContain('cancelling an order');
  });
});
