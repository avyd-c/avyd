import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { AssistantService, ExecuteAssistantResult } from './assistant.service';
import {
  ASSISTANT_ACTION_TTL_MS,
  ASSISTANT_CONFIRMATION_TEXT,
  ASSISTANT_LOOP_TIMEOUT_NOTE,
  ASSISTANT_LOOP_TRUNCATED_NOTE,
  ASSISTANT_READ_TOOLS,
  buildSalesReport,
  canonicalArgsHash,
  canonicalRecipeHash,
  INVENTORY_SEARCH_ROW_LIMIT,
  recipeTriples,
  salesReportInputFromOverview,
} from './assistant-tools';
import {
  ASSISTANT_EXECUTABLE_TOOLS,
  ASSISTANT_TOOLS,
} from '../dto/execute-assistant.dto';
import { KnowledgeService } from '../../knowledge/knowledge.service';
import { ReportsService } from '../../reports/reports.service';
import { ReportsModule } from '../../reports/reports.module';
import { OrderModule } from '../../order/order.module';
import { AssistantModule } from '../assistant.module';
import { PlanLimitExceededException } from '../../subscription/exceptions/plan-limit-exceeded.exception';
import type { MenuEngineeringReport } from '../../reports/menu-engineering';

const ownerId = randomUUID();
const categoryId = randomUUID();
const itemA = randomUUID();
const itemB = randomUUID();
const inventoryItemId = randomUUID();
const createdIngredientId = randomUUID();
const createdMenuItemId = randomUUID();
const conversationId = randomUUID();
const menuId = randomUUID();
const proposalActionId = randomUUID();
const orderIdVal = randomUUID();
const tableIdVal = randomUUID();
const reservationIdVal = randomUUID();
const registerIdVal = randomUUID();
const employeeIdVal = randomUUID();
const expenseIdVal = randomUUID();
const complaintIdVal = randomUUID();
const purchaseOrderIdVal = randomUUID();
const purchaseLineIdVal = randomUUID();
const supplierIdVal = randomUUID();
const shiftIdVal = randomUUID();
const ratingIdVal = randomUUID();

/** The env a deployment gets unless the operator changed it. */
const ENV = {
  AI_BASE_URL: 'https://api.example.test/v1',
  AI_API_KEY: 'sk-test',
  AI_MODEL: 'gapgpt-agent',
  AI_TIMEOUT_MS: '30000',
} as Record<string, string>;

/** One upstream `tool_calls` answer. */
function toolReply(name: string, args: unknown, content = '', id = 'c1') {
  return {
    model: 'gapgpt-agent',
    choices: [
      {
        message: {
          role: 'assistant',
          content,
          tool_calls: [
            {
              id,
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

/** One `tool_calls` entry a multi-call reply fixture wants to send. */
interface ToolCallFixture {
  id: string;
  name: string;
  args: unknown;
}

/** One upstream answer carrying several tool calls at once. */
function multiToolReply(calls: ToolCallFixture[]) {
  return {
    model: 'gapgpt-agent',
    choices: [
      {
        message: {
          role: 'assistant',
          content: '',
          tool_calls: calls.map((call) => ({
            id: call.id,
            type: 'function',
            function: {
              name: call.name,
              arguments: JSON.stringify(call.args),
            },
          })),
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

function jsonReply(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: jest.fn().mockResolvedValue(body),
  };
}

/** What the service actually posted to the vendor, parsed back. */
interface PostedUpstream {
  url: string;
  model: string;
  messages: { role: string; content: string }[];
  tools: { type: string; function: { name: string } }[];
}

function posted(fetchMock: jest.Mock, call = 0): PostedUpstream {
  const [url, init] = fetchMock.mock.calls[call] as [string, RequestInit];
  const raw = typeof init.body === 'string' ? init.body : '';
  const body = JSON.parse(raw) as Omit<PostedUpstream, 'url'>;
  return { url, ...body };
}

function menuItem(
  id: string,
  name: string,
  price: number,
  categoryId?: string,
) {
  return {
    _id: id,
    id,
    name,
    price,
    categoryId: categoryId ?? '',
    available: true,
    description: '',
    image: `./uploads/${id}.jpg`,
    menu: { _id: randomUUID(), userId: ownerId },
  };
}

/**
 * A menu tree holding `categoryId`, owned by `menuOwnerId`.
 *
 * `menuOwnerId` is what makes the ownership test possible: the owner list is
 * scoped by the repository query, but the service re-checks the populated tree,
 * so a category that only ever came back from another owner's menu is refused.
 */
function menuTree(menuOwnerId: string, categoryNames: [string, string][]) {
  return {
    id: randomUUID(),
    userId: menuOwnerId,
    name: 'منوی کافه',
    categories: categoryNames.map(([id, name]) => ({ id, name, items: [] })),
  };
}

/** A reports overview whose all-time summary deliberately differs from its trend. */
function reportsOverview() {
  return {
    range: { from: null, to: null, trendDays: 7, truncated: false },
    sales: {
      summary: { revenue: { total: 9_999_999 } },
      trend: {
        days: 7,
        from: '2026-10-10',
        to: '2026-10-16',
        points: [
          { date: '2026-10-15', orders: 2, revenue: 200000 },
          { date: '2026-10-16', orders: 1, revenue: 50000 },
        ],
        totals: { orders: 3, revenue: 250000 },
        previous: { orders: 2, revenue: 100000 },
      },
    },
    breakdowns: {
      topItems: [{ name: 'برگر', qty: 2, revenue: 200000 }],
    },
    inventory: {
      totalValue: 12500000,
      itemCount: 7,
      consumedValue: 0,
      lowStockCount: 2,
      expiringCount: 2,
      lowStock: [
        {
          id: randomUUID(),
          name: 'برنج',
          currentStock: 1,
          minStock: 5,
          baseUnit: 'kg',
        },
        {
          id: randomUUID(),
          name: 'گوشت',
          currentStock: 0.5,
          minStock: 3,
          baseUnit: 'kg',
        },
      ],
      expiring: [],
    },
  };
}

function reportsInsight() {
  return {
    days: 30,
    from: '2026-09-17',
    to: '2026-10-16',
    activeCustomers: 2,
    returningCustomers: 1,
    revenue: 400000,
    previousActiveCustomers: 1,
    previousRevenue: 100000,
    topCustomers: [
      { label: 'علی', value: 300000 },
      { label: 'مریم', value: 100000 },
    ],
  };
}

/**
 * The slice-A matrix `getMenuEngineering` answers with.
 *
 * Empty by default so a price proposal carries no margin row unless a test
 * primes one; a read test passes the rows it wants the card to show.
 */
function menuMatrix(
  overrides: Partial<MenuEngineeringReport> = {},
): MenuEngineeringReport {
  const rows = overrides.rows ?? [];
  return {
    range: { from: '2026-10-01', to: '2026-10-30', days: 30 },
    rows,
    totalRows: rows.length,
    truncated: false,
    medianUnitsSold: 0,
    medianMargin: 0,
    ...overrides,
  };
}

/** One slice-A matrix row with only the fields a test varies spelled out. */
function menuMatrixRow(
  overrides: Partial<MenuEngineeringReport['rows'][number]> = {},
): MenuEngineeringReport['rows'][number] {
  return {
    menuItemId: itemA,
    name: 'برگر',
    sellingPrice: 100000,
    unitCost: 40000,
    costKnown: true,
    margin: 60000,
    marginPercent: 60,
    unitsSold: 10,
    revenue: 1000000,
    classification: 'star',
    explanation: 'ستاره: هم پرفروش است و هم حاشیه سود خوبی دارد.',
    ...overrides,
  };
}

function setup(env: Record<string, string> = ENV) {
  const config = { get: jest.fn((key: string) => env[key]) };
  const i18n = { t: jest.fn((key: string) => key.replace(/_/g, ' ')) };

  const orderService = {
    listOrders: jest.fn(),
    getOrderDetail: jest.fn(),
    changeStatus: jest.fn(),
    listDebts: jest.fn(),
    settleDebt: jest.fn(),
    getDebtDetail: jest.fn(),
  };
  // W0-05: analytics cards read through ReportsService, never through the
  // order/inventory services the other tools still use.
  const reportsService = {
    getOverview: jest.fn(),
    getCustomerInsight: jest.fn(),
    getMenuEngineering: jest.fn(),
    getProfitLoss: jest.fn(),
  };
  const inventoryService = {
    getLowStock: jest.fn(),
    getExpiring: jest.fn(),
    getValuation: jest.fn(),
    listItems: jest.fn(),
    createItem: jest.fn(),
    getItemDetail: jest.fn(),
    stockIn: jest.fn(),
    adjust: jest.fn(),
    listProposals: jest.fn(),
  };
  const itemRepository = {
    findOwnedItemById: jest.fn(),
    updateItem: jest.fn(),
    createItem: jest.fn(),
  };
  const menuRepository = {
    findMenusByUserId: jest.fn(),
    findMenuById: jest.fn(),
  };
  const menuService = {
    createMenu: jest.fn(),
    createCategory: jest.fn(),
    updateMenu: jest.fn(),
    updateItem: jest.fn(),
    updateCategory: jest.fn(),
    getMenusByUserId: jest.fn(),
    getMenuById: jest.fn(),
    // W0-04: confirmed writes go through the menu module, never through its
    // repository. Defaults mirror a successful one-item write so a test only
    // states what it changes.
    repriceItems: jest.fn(),
    createItemCore: jest.fn(),
  };
  const recipeService = {
    upsertRecipe: jest.fn(),
    getRecipeByMenuItem: jest.fn(),
    getRecipeCost: jest.fn(),
  };
  const conversationService = {
    ensure: jest.fn(),
    findProposalBinding: jest.fn(),
    appendTurn: jest.fn(),
    markAction: jest.fn(),
    claimAction: jest.fn(),
    commitAction: jest.fn(),
    releaseAction: jest.fn(),
    readMemory: jest.fn(),
    recordMemory: jest.fn(),
    findClarification: jest.fn(),
    metrics: jest.fn(),
  };

  // سند §۳ expansion domains: defaults answer with one plausible owned row so
  // a dispatch test only states what it changes.
  const tableService = {
    list: jest.fn(),
    getById: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    listFloorSections: jest.fn(),
  };
  const reservationService = {
    list: jest.fn(),
    getById: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };
  const employeeService = {
    list: jest.fn(),
    get: jest.fn(),
    update: jest.fn(),
  };
  const cashRegisterService = {
    list: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    report: jest.fn(),
  };
  const shiftService = {
    report: jest.fn(),
    getOpenOwnerShift: jest.fn(),
    clockIn: jest.fn(),
    clockOut: jest.fn(),
    getShift: jest.fn(),
  };
  const expenseService = {
    list: jest.fn(),
    getById: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };
  const complaintService = {
    listComplaints: jest.fn(),
    getComplaintDetail: jest.fn(),
    updateComplaint: jest.fn(),
  };
  const ratingsService = {
    listOwnerRatings: jest.fn(),
    updateRating: jest.fn(),
  };
  const subscriptionService = { getSnapshot: jest.fn() };
  const purchaseOrderService = {
    list: jest.fn(),
    getById: jest.fn(),
    create: jest.fn(),
    approve: jest.fn(),
    receive: jest.fn(),
  };
  const supplierService = {
    list: jest.fn(),
    getById: jest.fn(),
  };
  const knowledgeService = new KnowledgeService(
    { knowledgeChunk: { findMany: jest.fn().mockResolvedValue([]) } } as never,
    { embed: jest.fn().mockResolvedValue(null) } as never,
  );
  jest.spyOn(knowledgeService, 'retrieve').mockResolvedValue([]);

  // Defaults, so a test only has to state what it changes.
  orderService.listOrders.mockResolvedValue({ items: [], total: 0 });
  reportsService.getOverview.mockResolvedValue(reportsOverview());
  reportsService.getCustomerInsight.mockResolvedValue(reportsInsight());
  // Empty by default: a price proposal then carries no margin row, and a test
  // that wants one primes the matrix it needs.
  reportsService.getMenuEngineering.mockResolvedValue(menuMatrix());
  inventoryService.getLowStock.mockResolvedValue([]);
  inventoryService.getExpiring.mockResolvedValue([]);
  inventoryService.getValuation.mockResolvedValue({
    totalValue: 0,
    lines: [],
  });
  inventoryService.listItems.mockResolvedValue({ items: [], total: 0 });
  inventoryService.createItem.mockResolvedValue({
    _id: createdIngredientId,
  });
  inventoryService.getItemDetail.mockResolvedValue({});
  // The post-write read-back always echoes the item the core was asked to
  // create, so a test about the recipe step never fails on the verification.
  let createdItem:
    | { name: string; price: number; categoryId: string; available: boolean }
    | undefined;
  itemRepository.findOwnedItemById.mockImplementation(
    (_userId: string, id: string) =>
      Promise.resolve(
        id === createdMenuItemId && createdItem
          ? menuItem(
              id,
              createdItem.name,
              createdItem.price,
              createdItem.categoryId,
            )
          : null,
      ),
  );
  itemRepository.updateItem.mockResolvedValue(null);
  itemRepository.createItem.mockResolvedValue({
    _id: createdMenuItemId,
  });
  menuService.repriceItems.mockImplementation(
    (
      _userId: string,
      writeRows: { itemId: string; price: number }[],
    ): Promise<unknown> =>
      Promise.resolve(
        writeRows.map((row) => ({
          itemId: row.itemId,
          before: 100000,
          after: row.price,
          slug: 'cafe',
          verified: true,
        })),
      ),
  );
  menuService.createItemCore.mockImplementation(
    (
      _userId: string,
      dto: {
        name: string;
        price: number;
        categoryId: string;
        available?: boolean;
      },
    ) => {
      createdItem = {
        name: dto.name,
        price: dto.price,
        categoryId: dto.categoryId,
        available: dto.available ?? true,
      };
      return Promise.resolve({ id: createdMenuItemId, slug: 'cafe' });
    },
  );
  menuRepository.findMenusByUserId.mockResolvedValue({
    items: [{ id: randomUUID(), name: 'منوی کافه' }],
    total: 1,
  });
  menuRepository.findMenuById.mockResolvedValue(null);
  menuService.getMenusByUserId.mockResolvedValue({
    items: [{ id: menuId, name: 'منوی کافه' }],
    total: 1,
  });
  menuService.getMenuById.mockResolvedValue({ id: menuId, userId: ownerId });
  // A successful service call hands back the id the audit row needs; an empty
  // id is a committed write we cannot trace and is a separate failure path.
  menuService.createMenu.mockResolvedValue({ id: randomUUID() });
  menuService.createCategory.mockImplementation(
    (_userId: string, dto: { name?: string }) =>
      Promise.resolve({ categories: [{ id: randomUUID(), name: dto.name }] }),
  );
  recipeService.upsertRecipe.mockResolvedValue({ recipeId: 'r1' });
  recipeService.getRecipeByMenuItem.mockResolvedValue(null);
  recipeService.getRecipeCost.mockResolvedValue({ lines: [], totalCost: 0 });
  // One stored thread, and `appendTurn` answers with the turns it now holds so
  // the turn index `execute` marks is the real one.
  conversationService.ensure.mockImplementation(
    (_userId: string, id?: string) => ({
      id: id ?? conversationId,
      title: '',
      messageCount: 0,
      messages: [],
      createdAt: '',
      updatedAt: '',
    }),
  );
  conversationService.appendTurn.mockImplementation(
    (_userId: string, id: string, turn: unknown) => ({
      id,
      title: '',
      messageCount: 1,
      messages: [turn],
      createdAt: '',
      updatedAt: '',
    }),
  );
  conversationService.claimAction.mockResolvedValue(true);
  conversationService.commitAction.mockResolvedValue(undefined);
  conversationService.releaseAction.mockResolvedValue(undefined);
  // #265: a fresh thread has no memory and a successful update is a no-op
  // unless the test states otherwise.
  conversationService.readMemory.mockResolvedValue({
    turns: 0,
    entities: [],
    numbers: [],
    truncated: false,
  });
  conversationService.recordMemory.mockResolvedValue(undefined);
  conversationService.findClarification.mockResolvedValue(null);
  orderService.getOrderDetail.mockResolvedValue({
    id: orderIdVal,
    orderNumber: '101',
    status: 'pending',
    customerName: 'علی',
    total: 50000,
    paidAmount: 0,
    remaining: 50000,
    items: [{ name: 'برگر', qty: 1, price: 50000 }],
  });
  orderService.changeStatus.mockResolvedValue({});
  orderService.listDebts.mockResolvedValue({
    items: [
      {
        orderId: orderIdVal,
        customerName: 'علی',
        customerPhone: '09120000000',
        orderNumber: '101',
        balance: 8000,
        total: 8000,
      },
    ],
    total: 1,
    totals: { balance: 8000 },
  });
  orderService.getDebtDetail.mockResolvedValue({
    debt: {
      orderId: orderIdVal,
      customerPhone: '09120000000',
      total: 8000,
      paid: 0,
      balance: 8000,
    },
    order: {
      orderNumber: '101',
      customerName: 'علی',
      total: 8000,
      status: 'served',
    },
  });
  orderService.settleDebt.mockResolvedValue({
    orderId: orderIdVal,
    customerPhone: '09120000000',
    total: 8000,
    paid: 5000,
    balance: 3000,
  });
  reportsService.getProfitLoss.mockResolvedValue({
    range: { from: '2026-10-10', to: '2026-10-16', days: 7 },
    revenue: 1000,
    discounts: 0,
    refunds: 0,
    cogs: 100,
    grossProfit: 900,
    expenses: 100,
    netProfit: 800,
    cashFlow: {},
  });
  inventoryService.listProposals.mockResolvedValue({
    proposals: [],
    total: 0,
    page: 1,
    limit: 50,
  });
  menuService.updateItem.mockResolvedValue({});
  menuService.updateCategory.mockResolvedValue({});
  menuService.getMenuById.mockResolvedValue({
    id: menuId,
    userId: ownerId,
    name: 'منوی کافه',
    theme: 'classic',
    description: '',
    defaultLanguage: 'fa',
  });
  const tableRow = {
    _id: tableIdVal,
    id: tableIdVal,
    label: 'میز ۱',
    capacity: 4,
    isActive: true,
    occupied: false,
    reserved: false,
  };
  tableService.list.mockResolvedValue({ items: [tableRow], total: 1 });
  tableService.getById.mockResolvedValue(tableRow);
  tableService.create.mockResolvedValue(tableRow);
  tableService.update.mockResolvedValue(tableRow);
  tableService.listFloorSections.mockResolvedValue({ items: [], total: 0 });
  const reservationRow = {
    _id: reservationIdVal,
    id: reservationIdVal,
    tableId: tableIdVal,
    customerName: 'علی',
    customerPhone: '09120000000',
    startsAt: new Date(Date.now() + 3_600_000).toISOString(),
    endsAt: new Date(Date.now() + 7_200_000).toISOString(),
    partySize: 2,
    status: 'confirmed',
  };
  reservationService.list.mockResolvedValue({
    items: [reservationRow],
    total: 1,
  });
  reservationService.getById.mockResolvedValue(reservationRow);
  reservationService.create.mockResolvedValue(reservationRow);
  reservationService.update.mockResolvedValue(reservationRow);
  const employeeRow = {
    _id: employeeIdVal,
    name: 'سارا',
    position: 'صندوقدار',
    isActive: true,
    cashRegisters: [registerIdVal],
  };
  employeeService.list.mockResolvedValue({ items: [employeeRow] });
  employeeService.get.mockResolvedValue({ employee: employeeRow });
  employeeService.update.mockResolvedValue({ employee: employeeRow });
  const registerRow = {
    _id: registerIdVal,
    id: registerIdVal,
    name: 'صندوق ۱',
    location: 'ورودی',
    isActive: true,
  };
  cashRegisterService.list.mockResolvedValue({ items: [registerRow] });
  cashRegisterService.findById.mockResolvedValue(registerRow);
  cashRegisterService.create.mockResolvedValue({ cashRegister: registerRow });
  cashRegisterService.update.mockResolvedValue({ cashRegister: registerRow });
  cashRegisterService.report.mockResolvedValue({
    cashRegister: registerRow,
    orders: {
      count: 1,
      total: 1000,
      byMethod: {
        cash: { orders: 1, total: 1000 },
        card: { orders: 0, total: 0 },
        credit: { orders: 0, total: 0 },
        unknown: { orders: 0, total: 0 },
      },
    },
    shifts: {
      sessions: 1,
      openingCash: 0,
      closingCash: 0,
      expectedCash: 1000,
      discrepancy: 0,
    },
  });
  shiftService.report.mockResolvedValue({
    items: [],
    totals: {
      sessions: 1,
      openingCash: 0,
      closingCash: 0,
      expectedCash: 1000,
      cashSalesTotal: 1000,
      orderCount: 2,
      discrepancy: 0,
    },
    total: 1,
    truncated: false,
  });
  shiftService.getOpenOwnerShift.mockResolvedValue({ shift: null });
  shiftService.clockIn.mockResolvedValue({
    shift: { _id: shiftIdVal, status: 'open' },
  });
  shiftService.clockOut.mockResolvedValue({
    shift: {
      _id: shiftIdVal,
      status: 'closed',
      closingCash: 900,
      discrepancy: 0,
    },
  });
  shiftService.getShift.mockResolvedValue({
    shift: { _id: shiftIdVal, status: 'closed' },
  });
  const expenseRow = {
    _id: expenseIdVal,
    id: expenseIdVal,
    category: 'rent',
    amount: 1000,
    date: '2026-12-01',
    note: '',
  };
  expenseService.list.mockResolvedValue({ items: [expenseRow], total: 1 });
  expenseService.getById.mockResolvedValue(expenseRow);
  expenseService.create.mockResolvedValue(expenseRow);
  expenseService.update.mockResolvedValue(expenseRow);
  const complaintRow = {
    _id: complaintIdVal,
    id: complaintIdVal,
    type: 'service',
    status: 'new',
    text: 'متن حساس شکایت',
    contact: '09120000000',
    reply: '',
    createdAt: new Date().toISOString(),
  };
  complaintService.listComplaints.mockResolvedValue({
    items: [complaintRow],
    total: 1,
  });
  complaintService.getComplaintDetail.mockResolvedValue(complaintRow);
  complaintService.updateComplaint.mockResolvedValue({
    ...complaintRow,
    reply: 'ممنون که گفتید',
  });
  ratingsService.listOwnerRatings.mockResolvedValue({
    itemId: itemA,
    average: 5,
    count: 1,
    items: [
      {
        id: ratingIdVal,
        stars: 5,
        comment: 'عالی بود',
        visible: true,
        createdAt: new Date().toISOString(),
      },
    ],
  });
  ratingsService.updateRating.mockResolvedValue({
    id: ratingIdVal,
    visible: false,
  });
  subscriptionService.getSnapshot.mockResolvedValue({
    plan: {
      id: randomUUID(),
      key: 'pro',
      name: 'پرو',
      limits: {
        menus: null,
        categories: null,
        items: null,
        orders: true,
        inventory: true,
        receipts: true,
        ai: true,
        loyalty: false,
        aiRequestsPerMonth: 100,
        employees: null,
        cashRegisters: null,
        storageBytes: null,
      },
    },
    usage: {
      menus: 1,
      categories: 1,
      items: 1,
      employees: 0,
      cashRegisters: 1,
      aiRequestsThisMonth: 10,
      storageBytes: 0,
    },
    subscription: {
      startDate: '2026-12-01',
      endDate: '2027-01-01',
      daysRemaining: 30,
      isExpiringSoon: false,
      durationInMonths: 1,
      pricePaid: 1000,
    },
  });
  const purchaseRow = {
    id: purchaseOrderIdVal,
    supplierId: supplierIdVal,
    supplierName: 'تأمین‌کنندهٔ نمونه',
    status: 'draft',
    totalAmount: 2000,
    items: [
      {
        id: purchaseLineIdVal,
        itemId: inventoryItemId,
        itemName: 'برنج',
        unit: 'kg',
        orderedQty: 2,
        receivedQty: 0,
        remainingQty: 2,
        unitPrice: 1000,
      },
    ],
  };
  purchaseOrderService.list.mockResolvedValue({
    items: [purchaseRow],
    total: 1,
  });
  purchaseOrderService.getById.mockResolvedValue(purchaseRow);
  purchaseOrderService.create.mockResolvedValue(purchaseRow);
  purchaseOrderService.approve.mockResolvedValue({
    ...purchaseRow,
    status: 'approved',
  });
  purchaseOrderService.receive.mockResolvedValue({
    ...purchaseRow,
    status: 'received',
  });
  supplierService.list.mockResolvedValue({
    items: [{ id: supplierIdVal, name: 'تأمین‌کنندهٔ نمونه' }],
    total: 1,
  });
  supplierService.getById.mockResolvedValue({
    id: supplierIdVal,
    name: 'تأمین‌کنندهٔ نمونه',
  });

  const fetchMock = jest.fn();
  const previousFetch = globalThis.fetch;
  globalThis.fetch = fetchMock as unknown as typeof fetch;

  const warn = jest
    .spyOn(Logger.prototype, 'warn')
    .mockImplementation(() => undefined);
  const error = jest
    .spyOn(Logger.prototype, 'error')
    .mockImplementation(() => undefined);
  // A real signal so the service always gets one, with the vendor timer swapped
  // for a no-op: nothing is dialled here, and a real 30s timer per call would
  // outlive the test file.
  const timeout = jest
    .spyOn(AbortSignal, 'timeout')
    .mockReturnValue(new AbortController().signal);

  // A stub, not a real quota: the counter is another service's contract, and
  // every test here states what the quota answers.
  const planLimits = {
    assertFeatureAllowed: jest.fn(),
    consumeAiQuota: jest.fn(),
    refundAiQuota: jest.fn(),
  };

  const auditService = {
    record: jest
      .fn()
      .mockImplementation(() => Promise.resolve({ id: randomUUID() })),
  };

  const service = new AssistantService(
    config as never,
    i18n as never,
    orderService as never,
    inventoryService as never,
    itemRepository as never,
    menuRepository as never,
    planLimits as never,
    conversationService as never,
    menuService as never,
    recipeService as never,
    undefined as never,
    auditService as never,
    reportsService as never,
    knowledgeService as never,
    tableService as never,
    reservationService as never,
    employeeService as never,
    cashRegisterService as never,
    shiftService as never,
    expenseService as never,
    complaintService as never,
    ratingsService as never,
    subscriptionService as never,
    purchaseOrderService as never,
    supplierService as never,
  );

  return {
    service,
    config,
    i18n,
    orderService,
    reportsService,
    inventoryService,
    planLimits,
    itemRepository,
    menuRepository,
    menuService,
    recipeService,
    conversationService,
    auditService,
    knowledgeService,
    tableService,
    reservationService,
    employeeService,
    cashRegisterService,
    shiftService,
    expenseService,
    complaintService,
    ratingsService,
    subscriptionService,
    purchaseOrderService,
    supplierService,
    fetch: fetchMock,
    warn,
    restore: () => {
      globalThis.fetch = previousFetch;
      warn.mockRestore();
      error.mockRestore();
      timeout.mockRestore();
    },
  };
}

/**
 * The stored proposal a strict-path confirmation is checked against.
 *
 * Write tests are about the write: they hand the helper the exact args they are
 * confirming, so the binding checks pass for the right reason and the write
 * assertions stay unchanged from before the binding existed.
 */
function withBinding(
  t: ReturnType<typeof setup>,
  dto: Record<string, unknown>,
): void {
  const args = (dto.args ?? {}) as Record<string, unknown>;
  const raw = args.recipe;
  const recipe =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : undefined;
  const ingredients = recipe ? recipeTriples(recipe.ingredients) : [];
  t.conversationService.findProposalBinding.mockResolvedValue({
    turnIndex: 0,
    argsHash: canonicalArgsHash(args),
    recipeHash: recipe ? canonicalRecipeHash(ingredients) : null,
    riskLevel: 1,
    expiresAt: new Date(Date.now() + ASSISTANT_ACTION_TTL_MS),
    actionStatus: null,
    action: {
      tool: dto.tool,
      args,
      ...(recipe ? { recipe: { ingredients } } : {}),
    },
  });
}

/** A stored proposal whose only variable is its current phase. */
function bindingWithStatus(
  actionStatus: 'applied' | 'dismissed' | 'executing' | null,
  tool = 'price_update',
  args: Record<string, unknown> = {
    itemIds: [itemA],
    percent: 10,
    direction: 'increase',
  },
) {
  return {
    turnIndex: 0,
    argsHash: canonicalArgsHash(args),
    recipeHash: null,
    riskLevel: 1,
    expiresAt: new Date(Date.now() + ASSISTANT_ACTION_TTL_MS),
    actionStatus,
    action: { tool, args },
  };
}

function executeConfirmed(
  t: ReturnType<typeof setup>,
  dto: Record<string, unknown>,
): Promise<ExecuteAssistantResult> {
  withBinding(t, dto);
  return t.service.execute(ownerId, {
    ...dto,
    actionId: proposalActionId,
  } as never);
}

let restoreAll: () => void = () => undefined;
afterEach(() => restoreAll());

describe('AssistantService', () => {
  describe('message', () => {
    it('answers with the model prose, the model id and the token usage', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(proseReply('فروش این هفته خوب بود.')),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'این هفته چطور بود؟',
      } as never);

      expect(result.text).toBe('فروش این هفته خوب بود.');
      expect(result.model).toBe('gapgpt-agent');
      expect(result.usage).toEqual({
        promptTokens: 9,
        completionTokens: 3,
        totalTokens: 12,
      });
      expect(result.report).toBeUndefined();
      expect(result.action).toBeUndefined();
    });

    it('posts to the OpenAI chat completions path with every tool attached on an unclassifiable prompt', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(proseReply('ok')));

      await t.service.message(ownerId, { prompt: 'سلام' } as never);

      const request = posted(t.fetch);
      expect(request.url).toBe('https://api.example.test/v1/chat/completions');
      expect(request.model).toBe('gapgpt-agent');
      expect(request.tools).toHaveLength(ASSISTANT_TOOLS.length);
      expect(request.tools[0].type).toBe('function');
      const [, init] = t.fetch.mock.calls[0] as [string, RequestInit];
      expect(init.method).toBe('POST');
      expect((init.headers as Record<string, string>).Authorization).toBe(
        'Bearer sk-test',
      );
    });

    it('maps the replayed history onto upstream content turns, oldest first', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(proseReply('ok')));

      await t.service.message(ownerId, {
        prompt: 'ادامه',
        history: [
          { role: 'user', text: 'سلام' },
          { role: 'assistant', text: 'سلام!' },
        ],
      } as never);

      expect(posted(t.fetch).messages).toEqual([
        expect.objectContaining({ role: 'system' }),
        { role: 'user', content: 'سلام' },
        { role: 'assistant', content: 'سلام!' },
        { role: 'user', content: 'ادامه' },
      ]);
    });

    it('refuses to reach the vendor at all when no API key is configured', async () => {
      const t = setup({ ...ENV, AI_API_KEY: '' });
      restoreAll = t.restore;

      await expect(
        t.service.message(ownerId, { prompt: 'سلام' } as never),
      ).rejects.toThrow(ServiceUnavailableException);
      await expect(
        t.service.message(ownerId, { prompt: 'سلام' } as never),
      ).rejects.toThrow('assistant.ai_not_configured');
      expect(t.fetch).not.toHaveBeenCalled();
    });

    it('maps an unreachable vendor to assistant.ai_upstream_error', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockRejectedValue(
        Object.assign(new Error('boom'), { code: 'ECONNREFUSED' }),
      );

      await expect(
        t.service.message(ownerId, { prompt: 'سلام' } as never),
      ).rejects.toThrow(BadGatewayException);
      expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
    });

    it('maps a rejected vendor answer to assistant.ai_upstream_error', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply({ error: 'rate limit' }, 429));

      await expect(
        t.service.message(ownerId, { prompt: 'سلام' } as never),
      ).rejects.toThrow('assistant.ai_upstream_error');
    });

    it('maps a 200 whose body is not a chat completion to assistant.ai_upstream_error', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply({ nope: true }));

      await expect(
        t.service.message(ownerId, { prompt: 'سلام' } as never),
      ).rejects.toThrow('assistant.ai_upstream_error');
    });

    it('refuses to return an answer that is empty text and no tool result', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(proseReply('   ')));

      await expect(
        t.service.message(ownerId, { prompt: 'سلام' } as never),
      ).rejects.toThrow('assistant.ai_upstream_error');
    });

    it('routes a sales question to one ReportsService overview, never an order walk', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(toolReply('sales_report', { days: 7 })),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'فروش',
      } as never);

      expect(result.report).toBeDefined();
      // The all-time summary says 9,999,999; the card carries the trend sum.
      expect(result.report?.metrics[0].value).toBe('250,000');
      expect(result.report?.rows?.[0]).toEqual({
        label: 'برگر',
        value: '200,000',
        share: 100,
      });
      expect(result.report?.generatedAt).toEqual(expect.any(String));
      expect(Number.isNaN(Date.parse(result.report!.generatedAt))).toBe(false);
      expect(t.reportsService.getOverview).toHaveBeenCalledTimes(1);
      expect(t.reportsService.getOverview).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({ include: ['sales', 'breakdowns'] }),
      );
      expect(t.orderService.listOrders).not.toHaveBeenCalled();
      expect(t.inventoryService.getLowStock).not.toHaveBeenCalled();
      expect(result.action).toBeUndefined();
      expect(result.text.trim()).not.toBe('');
    });

    it('resolves days=7 as seven local calendar days, not seven times 24 hours', async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date(2026, 0, 15, 9, 0, 0, 0));
      try {
        const t = setup();
        restoreAll = t.restore;
        t.fetch.mockResolvedValue(
          jsonReply(toolReply('sales_report', { days: 7 })),
        );

        await t.service.message(ownerId, { prompt: 'فروش' } as never);

        expect(t.reportsService.getOverview).toHaveBeenCalledTimes(1);
        expect(t.reportsService.getOverview).toHaveBeenCalledWith(ownerId, {
          from: '2026-01-09',
          to: '2026-01-15',
          include: ['sales', 'breakdowns'],
        });
      } finally {
        jest.useRealTimers();
      }
    });

    it('forwards explicit ISO from/to to the sales report', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('sales_report', { from: '2026-01-01', to: '2026-01-07' }),
        ),
      );

      await t.service.message(ownerId, { prompt: 'فروش' } as never);

      expect(t.reportsService.getOverview).toHaveBeenCalledWith(ownerId, {
        from: '2026-01-01',
        to: '2026-01-07',
        include: ['sales', 'breakdowns'],
      });
    });

    it('forwards explicit ISO from/to to the customer insight', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('customer_insight', {
            from: '2026-02-01',
            to: '2026-02-07',
          }),
        ),
      );

      await t.service.message(ownerId, { prompt: 'مشتری' } as never);

      expect(t.reportsService.getCustomerInsight).toHaveBeenCalledWith(
        ownerId,
        { from: '2026-02-01', to: '2026-02-07' },
      );
    });

    it('surfaces a 400 reports.invalid_range without walking any orders', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.reportsService.getOverview.mockRejectedValue(
        new BadRequestException('reports.invalid_range'),
      );
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('sales_report', { from: '2026-02-01', to: '2026-01-01' }),
        ),
      );

      await expect(
        t.service.message(ownerId, { prompt: 'فروش' } as never),
      ).rejects.toThrow('reports.invalid_range');
      expect(t.orderService.listOrders).not.toHaveBeenCalled();
      // Only the user's turn was stored; no card was rendered on a bad range.
      expect(t.conversationService.appendTurn).toHaveBeenCalledTimes(1);
    });

    it('routes a stock question to one inventory overview read, with no direct inventory call', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(toolReply('stock_audit', {})));

      const result = await t.service.message(ownerId, {
        prompt: 'موجودی',
      } as never);

      expect(result.report?.metrics[0].value).toBe('12,500,000');
      expect(result.report?.metrics[1].value).toBe('2');
      // "Stocked items" is the pantry total, not a repeat of "running out".
      expect(result.report?.metrics[2].value).toBe('7');
      // Most urgent first: the smallest relative stock is what has to be
      // reordered today, and the bars still scale against the largest row.
      expect(result.report?.rows?.map((r) => r.label)).toEqual([
        'گوشت',
        'برنج',
      ]);
      expect(result.report?.rows?.map((r) => r.share)).toEqual([50, 100]);
      expect(result.report?.generatedAt).toEqual(expect.any(String));
      expect(t.reportsService.getOverview).toHaveBeenCalledTimes(1);
      expect(t.reportsService.getOverview).toHaveBeenCalledWith(ownerId, {
        include: ['inventory'],
      });
      expect(t.inventoryService.getLowStock).not.toHaveBeenCalled();
      expect(t.inventoryService.getExpiring).not.toHaveBeenCalled();
      expect(t.inventoryService.getValuation).not.toHaveBeenCalled();
    });

    it('routes a customer question to one ReportsService customer insight', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(toolReply('customer_insight', { days: 30 })),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'مشتری‌ها',
      } as never);

      expect(result.report?.metrics[0].value).toBe('2');
      // The phone that appears in both windows is a returning customer.
      expect(result.report?.metrics[1].value).toBe('1');
      expect(result.report?.generatedAt).toEqual(expect.any(String));
      expect(t.reportsService.getCustomerInsight).toHaveBeenCalledTimes(1);
      expect(t.reportsService.getCustomerInsight).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({
          from: expect.any(String) as unknown as string,
          to: expect.any(String) as unknown as string,
        }),
      );
      expect(t.reportsService.getOverview).not.toHaveBeenCalled();
      expect(t.orderService.listOrders).not.toHaveBeenCalled();
    });

    it('renders a zeroed sales card for an empty window instead of crashing', async () => {
      const t = setup();
      restoreAll = t.restore;
      const empty = reportsOverview();
      empty.sales.trend.points = [];
      empty.sales.trend.totals = { orders: 0, revenue: 0 };
      empty.sales.trend.previous = { orders: 0, revenue: 0 };
      empty.breakdowns.topItems = [];
      t.reportsService.getOverview.mockResolvedValue(empty);
      t.fetch.mockResolvedValue(
        jsonReply(toolReply('sales_report', { days: 7 })),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'فروش',
      } as never);

      expect(result.report?.metrics.map((metric) => metric.value)).toEqual([
        '0',
        '0',
        '0',
      ]);
      expect(result.report?.rows).toBeUndefined();
      expect(result.report?.generatedAt).toEqual(expect.any(String));
    });

    it('never writes anything while answering a read-only question', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(toolReply('stock_audit', {})));

      await t.service.message(ownerId, { prompt: 'موجودی' } as never);

      expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
      expect(t.itemRepository.createItem).not.toHaveBeenCalled();
    });

    it('returns a price action whose args can be echoed straight back to /execute', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('price_update', {
            itemIds: [itemA],
            percent: 15,
            direction: 'increase',
          }),
        ),
      );
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'قیمت برگر',
      } as never);

      expect(result.action?.tool).toBe('price_update');
      expect(result.action?.args).toEqual({
        itemIds: [itemA],
        percent: 15,
        direction: 'increase',
      });
      expect(result.action?.changes).toEqual([
        { label: 'برگر', from: '100,000', to: '115,000' },
      ]);
      // The proposal is a proposal: nothing was repriced.
      expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
    });

    it('stores the binding columns with the draft the owner saw', async () => {
      const t = setup();
      restoreAll = t.restore;
      const args = {
        itemIds: [itemA],
        percent: 15,
        direction: 'increase',
      };
      t.fetch.mockResolvedValue(jsonReply(toolReply('price_update', args)));
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'قیمت برگر',
      } as never);
      const turns = t.conversationService.appendTurn.mock.calls.map(
        (call) => (call as unknown[])[2] as Record<string, unknown>,
      );

      expect(turns[1].argsHash).toBe(canonicalArgsHash(result.action!.args));
      expect(turns[1].riskLevel).toBe(result.action!.risk);
      expect(turns[1].expiresAt).toEqual(new Date(result.action!.expiresAt));
      expect(turns[1].recipeHash).toBeUndefined();
    });

    it('hashes a proposed recipe separately from its args', async () => {
      const t = setup();
      restoreAll = t.restore;
      const ingredients = [{ name: 'شیر', qty: 200, unit: 'ml' }];
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('menu_item', {
            categoryId,
            name: 'لاته',
            price: 60000,
            recipe: { suggested: true, ingredients },
          }),
        ),
      );
      t.menuRepository.findMenuById.mockResolvedValue(
        menuTree(ownerId, [[categoryId, 'نوشیدنی‌ها']]),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'لاته با رسپی',
      } as never);
      const draft = t.conversationService.appendTurn.mock.calls[1] as unknown[];
      const stored = draft[2] as Record<string, unknown>;

      const echoed = result.action!.args;
      const withoutRecipe = { ...echoed };
      delete withoutRecipe.recipe;
      expect(stored.recipeHash).toBe(canonicalRecipeHash(ingredients));
      expect(stored.argsHash).toBe(canonicalArgsHash(withoutRecipe));
      // Echoing the recipe does not change the args hash: only the separate
      // recipe hash binds what the owner ticks.
      expect(stored.argsHash).toBe(canonicalArgsHash(echoed));
    });

    it('recomputes the proposed price from the stored row, never from the arguments', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('price_update', {
            itemIds: [itemA],
            percent: 50,
            direction: 'decrease',
          }),
        ),
      );
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 200000),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'تخفیف',
      } as never);

      expect(result.action?.changes[0].to).toBe('100,000');
    });

    it('shows the margin impact of a proposed price from the slice-A cost', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('price_update', {
            itemIds: [itemA],
            percent: 15,
            direction: 'increase',
          }),
        ),
      );
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );
      t.reportsService.getMenuEngineering.mockResolvedValue(
        menuMatrix({ rows: [menuMatrixRow({ unitCost: 40000 })] }),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'قیمت برگر',
      } as never);

      expect(result.action?.changes).toEqual([
        { label: 'برگر', from: '100,000', to: '115,000' },
        // 60,000 / 100,000 = 60%; 75,000 / 115,000 = 65.2%.
        { label: 'حاشیه سود برگر', from: '60%', to: '65.2%' },
      ]);
      // A preview is still a proposal: nothing is repriced or audited.
      expect(t.menuService.repriceItems).not.toHaveBeenCalled();
      expect(t.auditService.record).not.toHaveBeenCalled();
    });

    it('keeps the price proposal when the margin preview is refused by the plan', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('price_update', {
            itemIds: [itemA],
            percent: 10,
            direction: 'increase',
          }),
        ),
      );
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );
      t.reportsService.getMenuEngineering.mockRejectedValue(
        new PlanLimitExceededException('plus'),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'قیمت برگر',
      } as never);

      // The preview needs the orders feature; the proposal is a menu
      // capability and still stands, without a margin row.
      expect(result.action?.changes).toEqual([
        { label: 'برگر', from: '100,000', to: '110,000' },
      ]);
      expect(t.menuService.repriceItems).not.toHaveBeenCalled();
    });

    it('omits the margin row for an item whose recipe cost is unknown', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('price_update', {
            itemIds: [itemA],
            percent: 10,
            direction: 'increase',
          }),
        ),
      );
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );
      // No active recipe: the matrix flags the cost as unknown, and the card
      // must not print a 100% margin it did not compute.
      t.reportsService.getMenuEngineering.mockResolvedValue(
        menuMatrix({
          rows: [menuMatrixRow({ costKnown: false, unitCost: 0 })],
        }),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'قیمت برگر',
      } as never);

      expect(result.action?.changes).toEqual([
        { label: 'برگر', from: '100,000', to: '110,000' },
      ]);
    });

    it('surfaces a margin-preview failure instead of a proposal without its margin', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('price_update', {
            itemIds: [itemA],
            percent: 10,
            direction: 'increase',
          }),
        ),
      );
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );
      // Only a plan refusal degrades to no margin rows; a real read failure
      // is not hidden behind a proposal.
      t.reportsService.getMenuEngineering.mockRejectedValue(
        new Error('db down'),
      );

      await expect(
        t.service.message(ownerId, { prompt: 'قیمت برگر' } as never),
      ).rejects.toThrow('db down');
      expect(t.menuService.repriceItems).not.toHaveBeenCalled();
      expect(t.auditService.record).not.toHaveBeenCalled();
    });

    it('returns a menu_item action naming the category the owner owns', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('menu_item', { categoryId, name: 'لاته', price: 60000 }),
        ),
      );
      t.menuRepository.findMenuById.mockResolvedValue(
        menuTree(ownerId, [
          [categoryId, 'نوشیدنی‌ها'],
          [randomUUID(), 'غذاها'],
        ]),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'آیتم جدید',
      } as never);

      expect(result.action?.tool).toBe('menu_item');
      expect(result.action?.description).toContain('نوشیدنی‌ها');
      expect(t.itemRepository.createItem).not.toHaveBeenCalled();
    });

    it('refuses a tool the registry does not publish', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(toolReply('drop_database', {})));

      await expect(
        t.service.message(ownerId, { prompt: '...' } as never),
      ).rejects.toThrow(BadRequestException);
      expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
    });

    it('refuses tool arguments the tool never declared', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(toolReply('sales_report', { days: 7, dropEverything: true })),
      );

      await expect(
        t.service.message(ownerId, { prompt: '...' } as never),
      ).rejects.toThrow('assistant.invalid_tool_args');
      expect(t.orderService.listOrders).not.toHaveBeenCalled();
    });

    it('reports another owner item as missing rather than pricing it', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('price_update', {
            itemIds: [itemA],
            percent: 10,
            direction: 'increase',
          }),
        ),
      );
      t.itemRepository.findOwnedItemById.mockResolvedValue(null);

      await expect(
        t.service.message(ownerId, { prompt: '...' } as never),
      ).rejects.toThrow(NotFoundException);
      expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
      // The target is proven before the margin preview reads anything.
      expect(t.reportsService.getMenuEngineering).not.toHaveBeenCalled();
    });
  });

  describe('write tool dispatch', () => {
    const WRITE_CASES: { tool: string; args: Record<string, unknown> }[] = [
      {
        tool: 'price_update',
        args: { itemIds: [itemA], percent: 10, direction: 'increase' },
      },
      { tool: 'menu_item', args: { categoryId, name: 'لاته', price: 60000 } },
      { tool: 'menu_create', args: { name: 'منوی صبحانه', theme: 'garden' } },
      { tool: 'category_create', args: { menuId, name: 'نوشیدنی‌ها' } },
      { tool: 'theme_apply', args: { menuId, theme: 'midnight' } },
      { tool: 'inventory_create', args: { name: 'برنج', unit: 'kg' } },
      {
        tool: 'stock_in',
        args: {
          itemId: inventoryItemId,
          qty: 5,
          unit: 'kg',
          unitPrice: 120000,
        },
      },
      {
        tool: 'stock_adjust',
        args: { itemId: inventoryItemId, delta: 3, unit: 'kg' },
      },
      { tool: 'item_update', args: { itemId: itemA, price: 120000 } },
      { tool: 'menu_update', args: { menuId, name: 'منوی جدید' } },
      { tool: 'category_update', args: { categoryId, name: 'دسرها' } },
      {
        tool: 'recipe_upsert',
        args: {
          menuItemId: itemA,
          recipe: {
            suggested: true,
            reason: 'رسپی استاندارد',
            ingredients: [{ name: 'برنج', qty: 100, unit: 'g' }],
          },
        },
      },
      {
        tool: 'order_status',
        args: { orderId: orderIdVal, status: 'preparing' },
      },
      { tool: 'table_create', args: { label: 'میز ۲', capacity: 2 } },
      { tool: 'table_update', args: { tableId: tableIdVal, capacity: 6 } },
      {
        tool: 'reservation_create',
        args: {
          tableId: tableIdVal,
          customerName: 'علی',
          startsAt: '2026-12-27T19:00:00',
          endsAt: '2026-12-27T21:00:00',
          partySize: 2,
        },
      },
      {
        tool: 'reservation_move',
        args: { reservationId: reservationIdVal, partySize: 3 },
      },
      {
        tool: 'purchase_order_create',
        args: {
          supplierId: supplierIdVal,
          items: [
            { itemId: inventoryItemId, qty: 2, unit: 'kg', unitPrice: 1000 },
          ],
        },
      },
      {
        tool: 'purchase_order_approve',
        args: { purchaseOrderId: purchaseOrderIdVal },
      },
      {
        tool: 'purchase_receive',
        args: {
          purchaseOrderId: purchaseOrderIdVal,
          items: [{ purchaseOrderItemId: purchaseLineIdVal, qty: 1 }],
        },
      },
      { tool: 'cash_register_create', args: { name: 'صندوق ۲' } },
      {
        tool: 'cash_register_update',
        args: { registerId: registerIdVal, name: 'صندوق جدید' },
      },
      {
        tool: 'shift_start',
        args: { registerId: registerIdVal, openingCash: 50000 },
      },
      { tool: 'shift_end', args: { closingCash: 90000 } },
      {
        tool: 'expense_create',
        args: { category: 'rent', amount: 1000, date: '2026-12-01' },
      },
      {
        tool: 'expense_update',
        args: { expenseId: expenseIdVal, amount: 2000 },
      },
      {
        tool: 'complaint_reply',
        args: { complaintId: complaintIdVal, reply: 'ممنون که گفتید' },
      },
      {
        tool: 'rating_visibility',
        args: { ratingId: ratingIdVal, itemId: itemA, visible: false },
      },
      {
        tool: 'employee_register_assign',
        args: { employeeId: employeeIdVal, registerIds: [registerIdVal] },
      },
      { tool: 'debt_settle', args: { orderId: orderIdVal, amount: 5000 } },
    ];

    /** The builders that resolve a stored row before building their card. */
    function primeDraftReads(t: ReturnType<typeof setup>, tool: string) {
      if (
        tool === 'price_update' ||
        tool === 'item_update' ||
        tool === 'recipe_upsert'
      ) {
        t.itemRepository.findOwnedItemById.mockResolvedValue(
          menuItem(itemA, 'برگر', 100000),
        );
      }
      if (tool === 'menu_item' || tool === 'category_update') {
        t.menuRepository.findMenuById.mockResolvedValue(
          menuTree(ownerId, [[categoryId, 'نوشیدنی‌ها']]),
        );
      }
      if (tool === 'purchase_receive') {
        t.purchaseOrderService.getById.mockResolvedValue({
          id: purchaseOrderIdVal,
          status: 'approved',
          supplierName: 'تأمین‌کنندهٔ نمونه',
          totalAmount: 2000,
          items: [
            {
              id: purchaseLineIdVal,
              itemName: 'برنج',
              unit: 'kg',
              orderedQty: 2,
              receivedQty: 0,
              unitPrice: 1000,
            },
          ],
        });
      }
      if (tool === 'shift_end') {
        t.shiftService.getOpenOwnerShift.mockResolvedValue({
          shift: {
            _id: shiftIdVal,
            expectedCash: 100000,
            discrepancy: 0,
            status: 'open',
          },
        });
      }
    }

    it('covers every executable tool exactly once', () => {
      expect(WRITE_CASES.map((entry) => entry.tool).sort()).toEqual(
        [...ASSISTANT_EXECUTABLE_TOOLS].sort(),
      );
    });

    it('proposes a real draft for every write tool and never the stock report', async () => {
      for (const entry of WRITE_CASES) {
        const t = setup();
        restoreAll = t.restore;
        t.fetch.mockResolvedValue(jsonReply(toolReply(entry.tool, entry.args)));
        primeDraftReads(t, entry.tool);

        const result = await t.service.message(ownerId, {
          prompt: 'این تغییر را انجام بده',
        } as never);

        expect(result.action?.tool).toBe(entry.tool);
        // Server-stamped tools carry one extra server-filled arg by design
        // (سند §۶): the echoed args plus the stamp, never a different shape.
        const stamped = ['purchase_receive', 'shift_end', 'debt_settle'];
        if (stamped.includes(entry.tool)) {
          expect(result.action?.args).toMatchObject(entry.args);
        } else {
          expect(result.action?.args).toEqual(entry.args);
        }
        expect(result.report).toBeUndefined();
        expect(result.action?.risk).toBeGreaterThanOrEqual(1);
        expect(result.action?.expiresAt).toBeDefined();
        // A proposal is a proposal: no write repository is touched.
        expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
        expect(t.itemRepository.createItem).not.toHaveBeenCalled();
        expect(t.inventoryService.createItem).not.toHaveBeenCalled();
        expect(t.inventoryService.stockIn).not.toHaveBeenCalled();
        expect(t.inventoryService.adjust).not.toHaveBeenCalled();
        expect(t.menuService.createMenu).not.toHaveBeenCalled();
        expect(t.menuService.createCategory).not.toHaveBeenCalled();
        expect(t.menuService.updateMenu).not.toHaveBeenCalled();
        // And no write falls into the stock report.
        expect(t.inventoryService.getLowStock).not.toHaveBeenCalled();
        expect(t.orderService.listOrders).not.toHaveBeenCalled();

        t.restore();
        restoreAll = () => undefined;
      }
    });

    it('never falls back to the stock report for menu_create', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(toolReply('menu_create', { name: 'منوی صبحانه' })),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'منوی جدید بساز',
      } as never);

      expect(result.action?.tool).toBe('menu_create');
      expect(result.report).toBeUndefined();
      expect(t.inventoryService.getLowStock).not.toHaveBeenCalled();
      expect(t.inventoryService.getExpiring).not.toHaveBeenCalled();
      expect(t.inventoryService.getValuation).not.toHaveBeenCalled();
    });

    it('marks a negative stock_adjust as L3 on the message path', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('stock_adjust', {
            itemId: inventoryItemId,
            delta: -2,
            unit: 'kg',
          }),
        ),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'دو کیلو از موجودی کم کن',
      } as never);

      expect(result.action?.tool).toBe('stock_adjust');
      expect(result.action?.risk).toBe(3);
      expect(result.action?.confirmationText).toBe('تأیید می‌کنم');
      expect(result.action?.expiresAt).toBeDefined();
      expect(result.report).toBeUndefined();
    });
  });

  describe('read tool dispatch', () => {
    const READ_CASES: { tool: string; args: Record<string, unknown> }[] = [
      { tool: 'sales_report', args: {} },
      { tool: 'stock_audit', args: {} },
      { tool: 'customer_insight', args: {} },
      { tool: 'inventory_search', args: {} },
      { tool: 'recipe_lookup', args: { menuItemId: itemA } },
      { tool: 'theme_suggest', args: {} },
      { tool: 'menu_engineering', args: {} },
      { tool: 'list_menus', args: {} },
      { tool: 'find_menu_items', args: { query: 'برگر' } },
      { tool: 'orders_overview', args: {} },
      { tool: 'order_lookup', args: { orderId: orderIdVal } },
      { tool: 'tables_overview', args: {} },
      { tool: 'reservations_overview', args: {} },
      { tool: 'purchase_overview', args: {} },
      { tool: 'stock_proposal_suggest', args: {} },
      { tool: 'stock_proposal_list', args: {} },
      { tool: 'reports_overview', args: {} },
      { tool: 'expense_report', args: {} },
      { tool: 'shift_report', args: {} },
      { tool: 'cash_register_report', args: { cashRegisterId: registerIdVal } },
      { tool: 'ratings_insight', args: {} },
      { tool: 'complaint_insight', args: {} },
      { tool: 'debt_report', args: {} },
      { tool: 'employee_list', args: {} },
      { tool: 'subscription_status', args: {} },
      { tool: 'daily_briefing', args: {} },
      { tool: 'app_help', args: { question: 'رسپی را از کجا تعریف کنم؟' } },
      { tool: 'capability_lookup', args: { topic: 'recipe' } },
    ];

    /** The reads each report needs; a read tool never touches a write mock. */
    function primeReportReads(t: ReturnType<typeof setup>, tool: string) {
      if (tool === 'inventory_search') {
        t.inventoryService.listItems.mockResolvedValue({
          items: [
            {
              _id: inventoryItemId,
              name: 'برنج',
              currentStock: 4000,
              minStock: 500,
              baseUnit: 'g',
            },
          ],
          total: 1,
        });
      }
      if (tool === 'menu_engineering') {
        t.reportsService.getMenuEngineering.mockResolvedValue(
          menuMatrix({ rows: [menuMatrixRow()] }),
        );
      }
      if (tool === 'ratings_insight') {
        t.reportsService.getOverview.mockResolvedValue({
          ...reportsOverview(),
          ratingsSummary: {
            average: 4.5,
            count: 3,
            distribution: [
              { stars: 5, count: 2 },
              { stars: 4, count: 1 },
            ],
            recent: [],
          },
        });
      }
      if (tool === 'recipe_lookup') {
        t.itemRepository.findOwnedItemById.mockResolvedValue(
          menuItem(itemA, 'برگر', 100000),
        );
        t.recipeService.getRecipeByMenuItem.mockResolvedValue({
          recipe: {
            ingredients: [{ inventoryItemId, qty: 150, unit: 'g' }],
          },
          ingredients: [
            {
              inventoryItemId,
              name: 'گوشت',
              qtyBase: 150,
              totalCost: 0,
              feasible: true,
              availableQty: 5000,
            },
          ],
        });
        t.recipeService.getRecipeCost.mockResolvedValue({
          lines: [{ inventoryItemId, totalCost: 45000 }],
          totalCost: 45000,
        });
      }
    }

    it('covers every read tool exactly once', () => {
      expect(READ_CASES.map((entry) => entry.tool).sort()).toEqual(
        [...ASSISTANT_READ_TOOLS].sort(),
      );
    });

    it('answers every read tool with a report and never with an action', async () => {
      for (const entry of READ_CASES) {
        const t = setup();
        restoreAll = t.restore;
        t.fetch.mockResolvedValue(jsonReply(toolReply(entry.tool, entry.args)));
        primeReportReads(t, entry.tool);

        const result = await t.service.message(ownerId, {
          prompt: 'این را ببین',
        } as never);

        expect(result.report).toBeDefined();
        expect(result.action).toBeUndefined();
        // The read path must never reach a write repository.
        expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
        expect(t.itemRepository.createItem).not.toHaveBeenCalled();
        expect(t.inventoryService.createItem).not.toHaveBeenCalled();
        expect(t.inventoryService.stockIn).not.toHaveBeenCalled();
        expect(t.inventoryService.adjust).not.toHaveBeenCalled();
        expect(t.menuService.createMenu).not.toHaveBeenCalled();
        expect(t.menuService.createCategory).not.toHaveBeenCalled();
        expect(t.menuService.updateMenu).not.toHaveBeenCalled();
        expect(t.recipeService.upsertRecipe).not.toHaveBeenCalled();

        t.restore();
        restoreAll = () => undefined;
      }
    });
  });

  describe('menu_engineering', () => {
    it('returns the slice-A matrix as a report card and never an action', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(toolReply('menu_engineering', {})));
      t.reportsService.getMenuEngineering.mockResolvedValue(
        menuMatrix({
          rows: [
            menuMatrixRow(),
            menuMatrixRow({ menuItemId: itemB, name: 'چای', unitsSold: 2 }),
          ],
          medianUnitsSold: 6,
          medianMargin: 30000,
        }),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'مهندسی منو',
      } as never);

      expect(result.action).toBeUndefined();
      expect(result.report?.title).toBe('مهندسی منو');
      expect(result.report?.rows).toHaveLength(2);
      expect(result.report?.metrics[0].value).toBe('2');
      // The card's rows are the analysed items, and they feed the evidence.
      expect(result.evidence?.[0]?.tool).toBe('menu_engineering');
      expect(result.evidence?.[0]?.sourceIds).toEqual([itemA, itemB]);
      // A read never writes.
      expect(t.menuService.repriceItems).not.toHaveBeenCalled();
      expect(t.auditService.record).not.toHaveBeenCalled();
    });

    it('reads the asking owner matrix over the local-day window', async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date(2026, 9, 16, 12, 0, 0, 0));
      try {
        const t = setup();
        restoreAll = t.restore;
        t.fetch.mockResolvedValue(
          jsonReply(toolReply('menu_engineering', { days: 7 })),
        );
        t.reportsService.getMenuEngineering.mockResolvedValue(
          menuMatrix({ rows: [menuMatrixRow()] }),
        );

        await t.service.message(ownerId, { prompt: 'مهندسی منو' } as never);

        // Seven LOCAL calendar days ending today, both ends inclusive, read
        // for the asking owner (the tenant predicate is slice A's).
        expect(t.reportsService.getMenuEngineering).toHaveBeenCalledWith(
          ownerId,
          { from: '2026-10-10', to: '2026-10-16' },
        );
      } finally {
        jest.useRealTimers();
      }
    });

    it('defaults the window to the last 30 local days', async () => {
      jest.useFakeTimers();
      jest.setSystemTime(new Date(2026, 9, 16, 12, 0, 0, 0));
      try {
        const t = setup();
        restoreAll = t.restore;
        t.fetch.mockResolvedValue(jsonReply(toolReply('menu_engineering', {})));
        t.reportsService.getMenuEngineering.mockResolvedValue(
          menuMatrix({ rows: [menuMatrixRow()] }),
        );

        await t.service.message(ownerId, { prompt: 'مهندسی منو' } as never);

        // No days argument: a month of LOCAL calendar days ending today.
        expect(t.reportsService.getMenuEngineering).toHaveBeenCalledWith(
          ownerId,
          { from: '2026-09-17', to: '2026-10-16' },
        );
      } finally {
        jest.useRealTimers();
      }
    });

    it('marks the card truncated when the reports clamp shortened the window', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(toolReply('menu_engineering', { days: 90 })),
      );
      t.reportsService.getMenuEngineering.mockResolvedValue(
        menuMatrix({
          rows: [menuMatrixRow()],
          range: { from: '2026-09-17', to: '2026-10-16', days: 30 },
        }),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'مهندسی منو',
      } as never);

      expect(result.report?.truncated).toBe(true);
      expect(result.report?.totalRows).toBe(90);
      expect(result.report?.footer).toContain(
        'فقط 30 روز از 90 روز نمایش داده شد.',
      );
    });

    it('says how many rows a truncated matrix left out', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(toolReply('menu_engineering', {})));
      const rows = Array.from({ length: 25 }, (_, index) =>
        menuMatrixRow({ name: `آیتم ${index}` }),
      );
      t.reportsService.getMenuEngineering.mockResolvedValue(
        menuMatrix({ rows, totalRows: 25, truncated: true }),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'مهندسی منو',
      } as never);

      expect(result.report?.truncated).toBe(true);
      expect(result.report?.totalRows).toBe(25);
      expect(result.report?.footer).toContain(
        'فقط 20 ردیف از 25 نمایش داده شد.',
      );
    });

    it('answers an item-less menu with its own 404 key', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(toolReply('menu_engineering', {})));

      await expect(
        t.service.message(ownerId, { prompt: 'مهندسی منو' } as never),
      ).rejects.toThrow('assistant.menu_engineering_no_items');
    });

    it('answers a plan without the orders feature in prose, not a 403', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(toolReply('menu_engineering', {})));
      t.reportsService.getMenuEngineering.mockRejectedValue(
        new PlanLimitExceededException('plus'),
      );

      const reply = await t.service.message(ownerId, {
        prompt: 'مهندسی منو',
      } as never);

      expect(reply.text).toBe(t.i18n.t('assistant.tool_not_available_on_plan'));
      expect(reply.report).toBeUndefined();
    });

    it('runs no tool and reads nothing when the AI quota is already spent', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.planLimits.consumeAiQuota.mockRejectedValue(
        new PlanLimitExceededException('plus'),
      );

      await expect(
        t.service.message(ownerId, { prompt: 'مهندسی منو' } as never),
      ).rejects.toThrow(PlanLimitExceededException);

      // The monthly AI limit is the first gate: no vendor call, no tool read.
      expect(t.fetch).not.toHaveBeenCalled();
      expect(t.reportsService.getMenuEngineering).not.toHaveBeenCalled();
    });
  });

  describe('execute', () => {
    it('refuses to run anything without an explicit confirmation', async () => {
      const t = setup();
      restoreAll = t.restore;

      await expect(
        executeConfirmed(t, {
          tool: 'price_update',
          args: { itemIds: [itemA], percent: 10, direction: 'increase' },
          confirmation: false,
        } as never),
      ).rejects.toThrow('assistant.confirmation_required');
      expect(t.itemRepository.findOwnedItemById).not.toHaveBeenCalled();
      expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
      // No confirmation, no write and no audit trail to leave behind.
      expect(t.menuService.repriceItems).not.toHaveBeenCalled();
      expect(t.auditService.record).not.toHaveBeenCalled();
    });

    it('refuses a read-only tool on the confirmation channel', async () => {
      const t = setup();
      restoreAll = t.restore;

      await expect(
        executeConfirmed(t, {
          tool: 'sales_report',
          args: { days: 7 },
          confirmation: true,
        } as never),
      ).rejects.toThrow('assistant.invalid_tool');
      expect(t.orderService.listOrders).not.toHaveBeenCalled();
      expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
    });

    it('refuses arguments outside the tool schema', async () => {
      const t = setup();
      restoreAll = t.restore;

      await expect(
        executeConfirmed(t, {
          tool: 'price_update',
          args: { itemIds: [itemA], percent: 900, direction: 'increase' },
          confirmation: true,
        } as never),
      ).rejects.toThrow('assistant.invalid_tool_args');
      expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
    });

    it('reprices every target through MenuService and records one audit per item', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.itemRepository.findOwnedItemById
        .mockResolvedValueOnce(menuItem(itemA, 'برگر', 100000))
        .mockResolvedValueOnce(menuItem(itemB, 'لاته', 50000));
      t.menuService.repriceItems.mockResolvedValue([
        {
          itemId: itemA,
          before: 100000,
          after: 110000,
          slug: 'cafe',
          verified: true,
        },
        {
          itemId: itemB,
          before: 50000,
          after: 55000,
          slug: 'cafe',
          verified: true,
        },
      ]);

      const result = await executeConfirmed(t, {
        tool: 'price_update',
        args: { itemIds: [itemA, itemB], percent: 10, direction: 'increase' },
        confirmation: true,
      } as never);

      expect(t.menuService.repriceItems).toHaveBeenCalledWith(ownerId, [
        { itemId: itemA, price: 110000 },
        { itemId: itemB, price: 55000 },
      ]);
      expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
      expect(t.auditService.record).toHaveBeenCalledTimes(2);
      expect(t.auditService.record).toHaveBeenNthCalledWith(1, {
        actorId: ownerId,
        action: 'assistant.price_update',
        targetType: 'item',
        targetId: itemA,
        conversationId,
        requestId: result.requestId,
        source: 'assistant',
        details: {
          before: { price: 100000 },
          after: { price: 110000 },
          conversationId,
          actionId: proposalActionId,
          requestId: result.requestId,
          source: 'assistant',
        },
      });
      expect(t.auditService.record).toHaveBeenNthCalledWith(2, {
        actorId: ownerId,
        action: 'assistant.price_update',
        targetType: 'item',
        targetId: itemB,
        conversationId,
        requestId: result.requestId,
        source: 'assistant',
        details: expect.objectContaining({
          before: { price: 50000 },
          after: { price: 55000 },
          requestId: result.requestId,
          source: 'assistant',
        }) as unknown as Record<string, unknown>,
      });
      expect(result.ok).toBe(true);
      expect(result.message).toBe(t.i18n.t('assistant.action_executed'));
      expect(result.requestId).toEqual(expect.any(String));
      expect(result.auditId).toEqual(expect.any(String));
      expect(result.result).toMatchObject({
        tool: 'price_update',
        verifiedAt: expect.any(String) as unknown as string,
        before: { [itemA]: 100000, [itemB]: 50000 },
        after: { [itemA]: 110000, [itemB]: 55000 },
      });
      expect(new Date(result.result?.verifiedAt ?? '').toISOString()).toBe(
        result.result?.verifiedAt,
      );
    });

    it('reprices at execution time, not from the price echoed in the arguments', async () => {
      const t = setup();
      restoreAll = t.restore;
      // The draft was priced at 100000; the row has moved to 120000 since.
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 120000),
      );

      await executeConfirmed(t, {
        tool: 'price_update',
        args: { itemIds: [itemA], percent: 10, direction: 'increase' },
        confirmation: true,
      } as never);

      expect(t.menuService.repriceItems).toHaveBeenCalledWith(ownerId, [
        { itemId: itemA, price: 132000 },
      ]);
      expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
    });

    it('writes nothing when one target belongs to another owner', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.itemRepository.findOwnedItemById
        .mockResolvedValueOnce(menuItem(itemA, 'برگر', 100000))
        .mockResolvedValueOnce(null);

      await expect(
        executeConfirmed(t, {
          tool: 'price_update',
          args: { itemIds: [itemA, itemB], percent: 10, direction: 'increase' },
          confirmation: true,
        } as never),
      ).rejects.toThrow(NotFoundException);
      // The first target resolved fine — it must still not be written.
      expect(t.menuService.repriceItems).not.toHaveBeenCalled();
      expect(t.auditService.record).not.toHaveBeenCalled();
      expect(t.conversationService.markAction).not.toHaveBeenCalled();
    });

    it('never lets a large decrease drive a price below zero', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 10),
      );

      await executeConfirmed(t, {
        tool: 'price_update',
        args: { itemIds: [itemA], percent: 90, direction: 'decrease' },
        confirmation: true,
      } as never);

      expect(t.menuService.repriceItems).toHaveBeenCalledWith(ownerId, [
        { itemId: itemA, price: 1 },
      ]);
    });

    it('passes the acting owner into every price write', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );

      await executeConfirmed(t, {
        tool: 'price_update',
        args: { itemIds: [itemA], percent: 10, direction: 'increase' },
        confirmation: true,
      } as never);

      // The menu service scopes the write by its first argument, so a call
      // shaped otherwise is a write to a row nobody proved ownership of.
      expect(t.menuService.repriceItems).toHaveBeenCalledTimes(1);
      expect((t.menuService.repriceItems.mock.calls[0] as unknown[])[0]).toBe(
        ownerId,
      );
    });

    it('prices every item of the named category, not the whole menu', async () => {
      const t = setup();
      restoreAll = t.restore;
      const otherCategoryId = randomUUID();
      t.menuRepository.findMenuById.mockResolvedValue({
        id: randomUUID(),
        userId: ownerId,
        name: 'منوی کافه',
        categories: [
          {
            id: categoryId,
            name: 'نوشیدنی‌ها',
            items: [{ id: itemA, name: 'برگر', price: 100000 }],
          },
          {
            id: otherCategoryId,
            name: 'غذاها',
            items: [{ id: itemB, name: 'پاستا', price: 90000 }],
          },
        ],
      });
      t.itemRepository.findOwnedItemById.mockImplementation(
        (_user: string, id: string) => menuItem(id, 'برگر', 100000),
      );

      await executeConfirmed(t, {
        tool: 'price_update',
        args: { categoryId, percent: 10, direction: 'increase' },
        confirmation: true,
      } as never);

      expect(t.itemRepository.findOwnedItemById).toHaveBeenCalledTimes(1);
      expect(t.itemRepository.findOwnedItemById).toHaveBeenCalledWith(
        ownerId,
        itemA,
      );
    });

    it('creates the menu item inside a category the owner owns', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.menuRepository.findMenuById.mockResolvedValue(
        menuTree(ownerId, [[categoryId, 'نوشیدنی‌ها']]),
      );

      const result = await executeConfirmed(t, {
        tool: 'menu_item',
        args: {
          categoryId,
          name: 'لاته',
          price: 60000,
          image: './uploads/latte.jpg',
        },
        confirmation: true,
      } as never);

      expect(t.menuService.createItemCore).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({
          categoryId,
          name: 'لاته',
          price: 60000,
          image: './uploads/latte.jpg',
          available: true,
        }),
      );
      expect(t.itemRepository.createItem).not.toHaveBeenCalled();
      expect(t.recipeService.upsertRecipe).not.toHaveBeenCalled();
      expect(result.ok).toBe(true);
      expect(result.result).toMatchObject({
        tool: 'menu_item',
        verifiedAt: expect.any(String) as unknown as string,
        after: { name: 'لاته', price: 60000 },
      });
      expect(t.auditService.record).toHaveBeenCalledTimes(1);
      expect(t.auditService.record).toHaveBeenCalledWith({
        actorId: ownerId,
        action: 'assistant.menu_item',
        targetType: 'item',
        targetId: createdMenuItemId,
        conversationId,
        requestId: result.requestId,
        source: 'assistant',
        details: expect.objectContaining({
          before: expect.objectContaining({
            categoryId,
          }) as unknown as Record<string, unknown>,
          after: expect.objectContaining({
            name: 'لاته',
            price: 60000,
            categoryId,
          }) as unknown as Record<string, unknown>,
          conversationId,
          actionId: proposalActionId,
          requestId: result.requestId,
          source: 'assistant',
        }) as unknown as Record<string, unknown>,
      });
    });

    it('creates a menu item without an image, because the assistant cannot upload one', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.menuRepository.findMenuById.mockResolvedValue(
        menuTree(ownerId, [[categoryId, 'نوشیدنی‌ها']]),
      );

      const result = await executeConfirmed(t, {
        tool: 'menu_item',
        args: { categoryId, name: 'لاته', price: 60000 },
        confirmation: true,
      } as never);

      // An imageless row is legitimate: the owner adds the photo later.
      expect(t.menuService.createItemCore).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({ image: '' }),
      );
      expect(result.ok).toBe(true);
    });

    it('refuses a menu item in a category that is not the owner own', async () => {
      const t = setup();
      restoreAll = t.restore;
      // Ownership now lives in MenuService: a foreign category is refused
      // there, before the assistant has any id to audit or verify.
      t.menuService.createItemCore.mockRejectedValue(
        new NotFoundException('menu.category_not_found'),
      );

      await expect(
        executeConfirmed(t, {
          tool: 'menu_item',
          args: {
            categoryId,
            name: 'لاته',
            price: 60000,
            image: './uploads/latte.jpg',
          },
          confirmation: true,
        } as never),
      ).rejects.toThrow(NotFoundException);
      expect(t.menuService.createItemCore).toHaveBeenCalledTimes(1);
      expect(t.itemRepository.createItem).not.toHaveBeenCalled();
      expect(t.auditService.record).not.toHaveBeenCalled();
    });

    it('never claims success when the repriced row reads back differently', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );
      t.menuService.repriceItems.mockResolvedValue([
        {
          itemId: itemA,
          before: 100000,
          after: 110000,
          slug: 'cafe',
          verified: false,
        },
      ]);

      await expect(
        executeConfirmed(t, {
          tool: 'price_update',
          args: { itemIds: [itemA], percent: 10, direction: 'increase' },
          confirmation: true,
        } as never),
      ).rejects.toThrow('assistant.post_verify_failed');

      // The transaction committed: the claim stays applied and the audit row
      // is still written. A retry replays instead of repricing twice.
      expect(t.conversationService.releaseAction).not.toHaveBeenCalled();
      expect(t.auditService.record).toHaveBeenCalledTimes(1);
      expect(t.conversationService.appendTurn).not.toHaveBeenCalled();
      expect(t.conversationService.markAction).not.toHaveBeenCalled();
    });

    it('never claims success when the created item cannot be read back', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.itemRepository.findOwnedItemById.mockResolvedValue(null);

      await expect(
        executeConfirmed(t, {
          tool: 'menu_item',
          args: { categoryId, name: 'لاته', price: 60000 },
          confirmation: true,
        } as never),
      ).rejects.toThrow('assistant.post_verify_failed');

      expect(t.menuService.createItemCore).toHaveBeenCalledTimes(1);
      // The item was committed: it is audited and the proposal stays claimed.
      expect(t.auditService.record).toHaveBeenCalledTimes(1);
      expect(t.conversationService.releaseAction).not.toHaveBeenCalled();
      expect(t.conversationService.appendTurn).not.toHaveBeenCalled();
    });

    it('keeps the claim when the write stands but its audit row cannot be recorded', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );
      t.auditService.record.mockRejectedValue(new Error('audit store down'));

      await expect(
        executeConfirmed(t, {
          tool: 'price_update',
          args: { itemIds: [itemA], percent: 10, direction: 'increase' },
          confirmation: true,
        } as never),
      ).rejects.toThrow('audit store down');

      expect(t.menuService.repriceItems).toHaveBeenCalledTimes(1);
      expect(t.conversationService.releaseAction).not.toHaveBeenCalled();
      expect(t.conversationService.appendTurn).not.toHaveBeenCalled();
    });

    it('reports a partial item when the recipe step fails, keeping the claim', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.recipeService.upsertRecipe.mockRejectedValue(
        new BadRequestException('inventory.recipe_empty_ingredients'),
      );

      const result = await executeConfirmed(t, {
        tool: 'menu_item',
        args: {
          categoryId,
          name: 'لاته',
          price: 60000,
          recipe: {
            create: true,
            ingredients: [
              { name: 'شیر', qty: 200, unit: 'ml', inventoryItemId },
            ],
          },
        },
        confirmation: true,
      } as never);

      expect(result.ok).toBe(false);
      expect(result.message).toBe(t.i18n.t('assistant.action_partial'));
      expect(result.partial).toEqual({
        step: 'recipe',
        itemId: createdMenuItemId,
      });
      expect(result.result).toMatchObject({
        tool: 'menu_item',
        verifiedAt: expect.any(String) as unknown as string,
      });
      expect(t.auditService.record).toHaveBeenCalledTimes(1);
      expect(t.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'assistant.menu_item' }),
      );
      expect(t.conversationService.releaseAction).not.toHaveBeenCalled();
      expect(t.conversationService.markAction).toHaveBeenCalledWith(
        ownerId,
        conversationId,
        0,
        'applied',
      );
      expect(t.conversationService.appendTurn).toHaveBeenCalledTimes(1);
    });

    it('never reports success when the recipe write returns no id', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.recipeService.upsertRecipe.mockResolvedValue({});

      await expect(
        executeConfirmed(t, {
          tool: 'menu_item',
          args: {
            categoryId,
            name: 'لاته',
            price: 60000,
            recipe: {
              create: true,
              ingredients: [
                { name: 'شیر', qty: 200, unit: 'ml', inventoryItemId },
              ],
            },
          },
          confirmation: true,
        } as never),
      ).rejects.toThrow('assistant.post_verify_failed');

      // Both committed steps are audited and the claim is retained.
      expect(t.auditService.record).toHaveBeenCalledTimes(2);
      expect(t.conversationService.releaseAction).not.toHaveBeenCalled();
      expect(t.conversationService.appendTurn).not.toHaveBeenCalled();
    });
  });

  describe('actionId idempotency', () => {
    const actionId = randomUUID();
    const priceArgs = {
      itemIds: [itemA],
      percent: 10,
      direction: 'increase',
    };

    /** A stored binding with every check passing, ready to be overridden. */
    function strictBinding(
      overrides: Record<string, unknown> = {},
      tool = 'price_update',
      args: Record<string, unknown> = priceArgs,
    ) {
      return {
        turnIndex: 0,
        argsHash: canonicalArgsHash(args),
        recipeHash: null,
        riskLevel: 1,
        expiresAt: new Date(Date.now() + ASSISTANT_ACTION_TTL_MS),
        actionStatus: null,
        action: { tool, args },
        ...overrides,
      };
    }

    /** A stored proposal turn carrying `actionId`, the one a reload shows. */
    function withProposal(t: ReturnType<typeof setup>) {
      t.conversationService.ensure.mockResolvedValue({
        id: conversationId,
        title: '',
        messageCount: 1,
        createdAt: '',
        updatedAt: '',
        messages: [
          {
            role: 'assistant',
            text: 'پیشنهاد تغییر قیمت',
            createdAt: '2026-03-08T10:00:00.000Z',
            action: {
              actionId,
              tool: 'price_update',
              args: {
                itemIds: [itemA],
                percent: 10,
                direction: 'increase',
              },
            },
          },
        ],
      });
    }

    it('claims the stored proposal before running the confirmed write', async () => {
      const t = setup();
      restoreAll = t.restore;
      withProposal(t);
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );

      const result = await executeConfirmed(t, {
        tool: 'price_update',
        args: { itemIds: [itemA], percent: 10, direction: 'increase' },
        confirmation: true,
        conversationId,
        actionId,
      } as never);

      expect(t.conversationService.claimAction).toHaveBeenCalledWith(
        ownerId,
        conversationId,
        0,
      );
      expect(t.menuService.repriceItems).toHaveBeenCalledTimes(1);
      expect(result.ok).toBe(true);
      expect(result.conversationId).toBe(conversationId);
      expect(result.replayed).toBeUndefined();
    });

    it('two concurrent confirmations write once and the loser sees the true phase', async () => {
      const t = setup();
      restoreAll = t.restore;
      withProposal(t);
      const request = {
        tool: 'price_update',
        args: { itemIds: [itemA], percent: 10, direction: 'increase' },
        confirmation: true,
        conversationId,
        actionId,
      } as never;

      // Hold the first write open until the second request has lost the claim.
      let openWrite!: () => void;
      const writeGate = new Promise<void>((resolve) => {
        openWrite = resolve;
      });
      let reachedWrite!: () => void;
      const reached = new Promise<void>((resolve) => {
        reachedWrite = resolve;
      });
      t.itemRepository.findOwnedItemById.mockImplementation(
        (_userId: string, id: string) => {
          reachedWrite();
          return writeGate.then(() => menuItem(id, 'برگر', 100000));
        },
      );
      t.conversationService.claimAction
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false);

      const first = executeConfirmed(t, request);
      await reached;
      // The second request reads pending, loses the claim, then re-reads the
      // turn while the first write is still in flight: `executing`.
      t.conversationService.findProposalBinding
        .mockResolvedValueOnce(bindingWithStatus(null))
        .mockResolvedValueOnce(bindingWithStatus('executing'));
      const second = t.service.execute(ownerId, request);

      await expect(second).rejects.toThrow('assistant.action_in_progress');
      openWrite();
      await expect(first).resolves.toMatchObject({ ok: true });

      expect(t.conversationService.claimAction).toHaveBeenCalledTimes(2);
      expect(t.menuService.repriceItems).toHaveBeenCalledTimes(1);
      expect(t.conversationService.appendTurn).toHaveBeenCalledTimes(1);
      expect(t.conversationService.commitAction).toHaveBeenCalledWith(
        ownerId,
        conversationId,
        0,
      );
    });

    it('refuses a losing claimant while the first write is still executing', async () => {
      const t = setup();
      restoreAll = t.restore;
      withProposal(t);
      t.conversationService.claimAction.mockResolvedValue(false);
      t.conversationService.findProposalBinding
        .mockResolvedValueOnce(bindingWithStatus(null))
        .mockResolvedValueOnce(bindingWithStatus('executing'));

      const failure = t.service.execute(ownerId, {
        tool: 'price_update',
        args: { itemIds: [itemA], percent: 10, direction: 'increase' },
        confirmation: true,
        conversationId,
        actionId,
      } as never);

      await expect(failure).rejects.toThrow(ConflictException);
      await expect(failure).rejects.toThrow('assistant.action_in_progress');
      expect(t.itemRepository.findOwnedItemById).not.toHaveBeenCalled();
      expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
      expect(t.conversationService.appendTurn).not.toHaveBeenCalled();
      // A refused duplicate is not AI work: the charged quota is returned.
      expect(t.planLimits.refundAiQuota).toHaveBeenCalledWith(ownerId);
    });

    it('replays only when a losing claimant sees the write was committed', async () => {
      const t = setup();
      restoreAll = t.restore;
      withProposal(t);
      t.conversationService.claimAction.mockResolvedValue(false);
      t.conversationService.findProposalBinding
        .mockResolvedValueOnce(bindingWithStatus(null))
        .mockResolvedValueOnce(bindingWithStatus('applied'));

      const result = await t.service.execute(ownerId, {
        tool: 'price_update',
        args: { itemIds: [itemA], percent: 10, direction: 'increase' },
        confirmation: true,
        conversationId,
        actionId,
      } as never);

      expect(t.itemRepository.findOwnedItemById).not.toHaveBeenCalled();
      expect(t.conversationService.appendTurn).not.toHaveBeenCalled();
      expect(result).toEqual({
        ok: true,
        message: t.i18n.t('assistant.action_executed'),
        conversationId,
        replayed: true,
      });
    });

    it('refuses an actionId that is not a proposal in the conversation', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.conversationService.findProposalBinding.mockResolvedValue(null);

      await expect(
        t.service.execute(ownerId, {
          tool: 'price_update',
          args: { itemIds: [itemA], percent: 10, direction: 'increase' },
          confirmation: true,
          conversationId,
          actionId,
        } as never),
      ).rejects.toThrow('assistant.action_not_found');
      expect(t.conversationService.claimAction).not.toHaveBeenCalled();
      expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
    });

    it('releases the claim when the write itself fails', async () => {
      const t = setup();
      restoreAll = t.restore;
      withProposal(t);
      t.itemRepository.findOwnedItemById.mockResolvedValue(null);

      await expect(
        executeConfirmed(t, {
          tool: 'price_update',
          args: { itemIds: [itemA], percent: 10, direction: 'increase' },
          confirmation: true,
          conversationId,
          actionId,
        } as never),
      ).rejects.toThrow(NotFoundException);

      expect(t.conversationService.releaseAction).toHaveBeenCalledWith(
        ownerId,
        conversationId,
        0,
      );
      expect(t.conversationService.appendTurn).not.toHaveBeenCalled();
      expect(t.conversationService.markAction).not.toHaveBeenCalled();
      expect(t.conversationService.commitAction).not.toHaveBeenCalled();
    });

    describe('proposal binding', () => {
      it('refuses different args with zero writes', async () => {
        const t = setup();
        restoreAll = t.restore;
        t.conversationService.findProposalBinding.mockResolvedValue(
          strictBinding(),
        );
        t.itemRepository.findOwnedItemById.mockResolvedValue(
          menuItem(itemA, 'برگر', 100000),
        );

        await expect(
          t.service.execute(ownerId, {
            tool: 'price_update',
            args: { ...priceArgs, percent: 20 },
            confirmation: true,
            conversationId,
            actionId,
          } as never),
        ).rejects.toThrow('assistant.proposal_mismatch');

        expect(t.conversationService.claimAction).not.toHaveBeenCalled();
        expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
        expect(t.conversationService.appendTurn).not.toHaveBeenCalled();
      });

      it('requires an actionId by default', async () => {
        const t = setup();
        restoreAll = t.restore;

        await expect(
          t.service.execute(ownerId, {
            tool: 'price_update',
            args: priceArgs,
            confirmation: true,
            conversationId,
          } as never),
        ).rejects.toThrow('assistant.action_required');

        expect(
          t.conversationService.findProposalBinding,
        ).not.toHaveBeenCalled();
        expect(t.conversationService.claimAction).not.toHaveBeenCalled();
        expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
      });

      it('refuses an expired proposal before claiming it', async () => {
        const t = setup();
        restoreAll = t.restore;
        t.conversationService.findProposalBinding.mockResolvedValue(
          strictBinding({ expiresAt: new Date(Date.now() - 1000) }),
        );

        await expect(
          t.service.execute(ownerId, {
            tool: 'price_update',
            args: priceArgs,
            confirmation: true,
            conversationId,
            actionId,
          } as never),
        ).rejects.toThrow('assistant.proposal_expired');

        expect(t.conversationService.claimAction).not.toHaveBeenCalled();
        expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
        expect(t.conversationService.appendTurn).not.toHaveBeenCalled();
      });

      it('replays a decided proposal without a write or a new turn', async () => {
        const t = setup();
        restoreAll = t.restore;
        t.conversationService.findProposalBinding.mockResolvedValue(
          strictBinding({ actionStatus: 'applied' }),
        );

        const result = await t.service.execute(ownerId, {
          tool: 'price_update',
          args: priceArgs,
          confirmation: true,
          conversationId,
          actionId,
        } as never);

        expect(result).toEqual({
          ok: true,
          message: t.i18n.t('assistant.action_executed'),
          conversationId,
          replayed: true,
        });
        expect(t.conversationService.claimAction).not.toHaveBeenCalled();
        expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
        expect(t.conversationService.appendTurn).not.toHaveBeenCalled();
      });

      it('refuses an executing proposal before claiming or charging', async () => {
        const t = setup();
        restoreAll = t.restore;
        t.conversationService.findProposalBinding.mockResolvedValue(
          strictBinding({ actionStatus: 'executing' }),
        );

        const failure = t.service.execute(ownerId, {
          tool: 'price_update',
          args: priceArgs,
          confirmation: true,
          conversationId,
          actionId,
        } as never);

        await expect(failure).rejects.toThrow(ConflictException);
        await expect(failure).rejects.toThrow('assistant.action_in_progress');
        expect(t.conversationService.claimAction).not.toHaveBeenCalled();
        expect(t.planLimits.consumeAiQuota).not.toHaveBeenCalled();
        expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
        expect(t.conversationService.appendTurn).not.toHaveBeenCalled();
      });

      const proposedRecipe = {
        categoryId,
        name: 'لاته',
        price: 60000,
        recipe: {
          suggested: true,
          ingredients: [{ name: 'شیر', qty: 200, unit: 'ml' }],
        },
      };

      it.each([
        [
          'a changed quantity',
          {
            ...proposedRecipe,
            recipe: {
              create: true,
              ingredients: [
                { name: 'شیر', qty: 300, unit: 'ml', inventoryItemId },
              ],
            },
          },
        ],
        [
          'an ingredient the owner never approved',
          {
            ...proposedRecipe,
            recipe: {
              create: true,
              ingredients: [
                { name: 'شیر', qty: 200, unit: 'ml', inventoryItemId },
                { name: 'یخ', qty: 3, unit: 'عدد', createIfMissing: true },
              ],
            },
          },
        ],
        [
          'an approved ingredient echoed twice',
          {
            ...proposedRecipe,
            recipe: {
              create: true,
              ingredients: [
                { name: 'شیر', qty: 200, unit: 'ml', inventoryItemId },
                { name: 'شیر', qty: 200, unit: 'ml', inventoryItemId },
              ],
            },
          },
        ],
      ])('refuses %s in the recipe', async (_label, args) => {
        const t = setup();
        restoreAll = t.restore;
        t.conversationService.findProposalBinding.mockResolvedValue({
          ...strictBinding({}, 'menu_item', proposedRecipe),
          recipeHash: canonicalRecipeHash(proposedRecipe.recipe.ingredients),
          action: {
            tool: 'menu_item',
            args: proposedRecipe,
            recipe: {
              ingredients: [{ name: 'شیر', qty: 200, unit: 'ml' }],
            },
          },
        });

        await expect(
          t.service.execute(ownerId, {
            tool: 'menu_item',
            args,
            confirmation: true,
            conversationId,
            actionId,
          } as never),
        ).rejects.toThrow('assistant.proposal_mismatch');

        expect(t.conversationService.claimAction).not.toHaveBeenCalled();
        expect(t.itemRepository.createItem).not.toHaveBeenCalled();
        expect(t.conversationService.appendTurn).not.toHaveBeenCalled();
      });

      it('allows the owner to deselect one proposed ingredient', async () => {
        const t = setup();
        restoreAll = t.restore;
        t.menuRepository.findMenuById.mockResolvedValue(
          menuTree(ownerId, [[categoryId, 'نوشیدنی‌ها']]),
        );
        const proposedIngredients = [
          { name: 'شیر', qty: 200, unit: 'ml' },
          { name: 'یخ', qty: 3, unit: 'عدد' },
        ];
        const proposedWithTwo = {
          ...proposedRecipe,
          recipe: { suggested: true, ingredients: proposedIngredients },
        };
        t.conversationService.findProposalBinding.mockResolvedValue({
          ...strictBinding({}, 'menu_item', proposedWithTwo),
          recipeHash: canonicalRecipeHash(proposedIngredients),
          action: {
            tool: 'menu_item',
            args: proposedWithTwo,
            recipe: { ingredients: proposedIngredients },
          },
        });

        await t.service.execute(ownerId, {
          tool: 'menu_item',
          args: {
            ...proposedRecipe,
            recipe: {
              create: true,
              ingredients: [
                { name: 'شیر', qty: 200, unit: 'ml', inventoryItemId },
              ],
            },
          },
          confirmation: true,
          conversationId,
          actionId,
        } as never);

        expect(t.menuService.createItemCore).toHaveBeenCalledTimes(1);
        expect(t.recipeService.upsertRecipe).toHaveBeenCalledTimes(1);
        expect(t.recipeService.upsertRecipe).toHaveBeenCalledWith(ownerId, {
          menuItemId: createdMenuItemId,
          ingredients: [{ inventoryItemId, qty: 200, unit: 'ml' }],
          notes: '',
        });
      });

      it('allows the owner to decline the whole recipe', async () => {
        const t = setup();
        restoreAll = t.restore;
        t.menuRepository.findMenuById.mockResolvedValue(
          menuTree(ownerId, [[categoryId, 'نوشیدنی‌ها']]),
        );
        t.conversationService.findProposalBinding.mockResolvedValue({
          ...strictBinding({}, 'menu_item', proposedRecipe),
          recipeHash: canonicalRecipeHash(proposedRecipe.recipe.ingredients),
          action: {
            tool: 'menu_item',
            args: proposedRecipe,
            recipe: {
              ingredients: [{ name: 'شیر', qty: 200, unit: 'ml' }],
            },
          },
        });

        await t.service.execute(ownerId, {
          tool: 'menu_item',
          args: { categoryId, name: 'لاته', price: 60000 },
          confirmation: true,
          conversationId,
          actionId,
        } as never);

        expect(t.menuService.createItemCore).toHaveBeenCalledTimes(1);
        expect(t.recipeService.upsertRecipe).not.toHaveBeenCalled();
      });

      const adjustArgs = {
        itemId: inventoryItemId,
        delta: -2,
        unit: 'kg',
      };

      it('requires the exact phrase for an L3 write', async () => {
        const t = setup();
        restoreAll = t.restore;
        t.conversationService.findProposalBinding.mockResolvedValue(
          strictBinding({ riskLevel: 3 }, 'stock_adjust', adjustArgs),
        );

        await expect(
          t.service.execute(ownerId, {
            tool: 'stock_adjust',
            args: adjustArgs,
            confirmation: true,
            conversationId,
            actionId,
          } as never),
        ).rejects.toThrow('assistant.confirmation_text_required');
        expect(t.inventoryService.adjust).not.toHaveBeenCalled();
        expect(t.conversationService.claimAction).not.toHaveBeenCalled();

        await t.service.execute(ownerId, {
          tool: 'stock_adjust',
          args: adjustArgs,
          confirmation: true,
          confirmationText: ASSISTANT_CONFIRMATION_TEXT,
          conversationId,
          actionId,
        } as never);
        expect(t.inventoryService.adjust).toHaveBeenCalledWith(
          ownerId,
          adjustArgs,
        );
      });

      it('keeps the legacy path when the operator opts in', async () => {
        const t = setup({
          ...ENV,
          ASSISTANT_LEGACY_EXECUTE: 'true',
        });
        restoreAll = t.restore;
        t.itemRepository.findOwnedItemById.mockResolvedValue(
          menuItem(itemA, 'برگر', 100000),
        );

        await t.service.execute(ownerId, {
          tool: 'price_update',
          args: priceArgs,
          confirmation: true,
          conversationId,
        } as never);

        expect(
          t.conversationService.findProposalBinding,
        ).not.toHaveBeenCalled();
        expect(t.menuService.repriceItems).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe('plan entitlement', () => {
    function quotaSpent(t: ReturnType<typeof setup>) {
      t.planLimits.consumeAiQuota.mockRejectedValue(
        new ForbiddenException('subscription.ai_quota_exhausted'),
      );
    }

    it('charges one unit of the monthly quota for a question', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(proseReply('ok')));

      await t.service.message(ownerId, { prompt: 'سلام' } as never);

      expect(t.planLimits.consumeAiQuota).toHaveBeenCalledWith(ownerId);
      // The quota is the gate: the on/off AI flag is never consulted here, or
      // a paid tenant would be charged without the plan ever being checked.
      expect(t.planLimits.assertFeatureAllowed).not.toHaveBeenCalled();
    });

    it('charges the same monthly quota for a confirmed action', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 150000),
      );

      await executeConfirmed(t, {
        tool: 'price_update',
        args: { itemIds: [itemA], percent: 10, direction: 'increase' },
        confirmation: true,
      } as never);

      // An action is an AI request too: it is metered on the same monthly
      // counter as the question that proposed it.
      expect(t.planLimits.consumeAiQuota).toHaveBeenCalledWith(ownerId);
      expect(t.planLimits.assertFeatureAllowed).not.toHaveBeenCalled();
    });

    it('refuses a question once the month quota is spent, before the vendor', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(proseReply('ok')));
      quotaSpent(t);

      const failure = t.service.message(ownerId, { prompt: 'سلام' } as never);

      await expect(failure).rejects.toBeInstanceOf(ForbiddenException);
      await expect(failure).rejects.toThrow('subscription.ai_quota_exhausted');
      expect(t.fetch).not.toHaveBeenCalled();
      expect(t.orderService.listOrders).not.toHaveBeenCalled();
    });

    it('refuses a confirmed action once the quota is spent, writing nothing', async () => {
      const t = setup();
      restoreAll = t.restore;
      quotaSpent(t);

      const failure = executeConfirmed(t, {
        tool: 'price_update',
        args: { itemIds: [itemA], percent: 10, direction: 'increase' },
        confirmation: true,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(ForbiddenException);
      await expect(failure).rejects.toThrow('subscription.ai_quota_exhausted');
      expect(t.itemRepository.findOwnedItemById).not.toHaveBeenCalled();
      expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
      expect(t.itemRepository.createItem).not.toHaveBeenCalled();
      expect(t.menuRepository.findMenusByUserId).not.toHaveBeenCalled();
    });

    it('does not charge the quota when the assistant is not configured', async () => {
      const t = setup({ ...ENV, AI_API_KEY: '' });
      restoreAll = t.restore;

      await expect(
        t.service.message(ownerId, { prompt: 'سلام' } as never),
      ).rejects.toThrow('assistant.ai_not_configured');

      // W0-09: an unconfigured server rendered no service, so the request is
      // free — settings are read before the charge.
      expect(t.planLimits.consumeAiQuota).not.toHaveBeenCalled();
      expect(t.fetch).not.toHaveBeenCalled();
    });

    it('refunds the charge when the vendor fails', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue({ ok: false, status: 502 } as never);

      await expect(
        t.service.message(ownerId, { prompt: 'سلام' } as never),
      ).rejects.toThrow('assistant.ai_upstream_error');

      expect(t.planLimits.consumeAiQuota).toHaveBeenCalledWith(ownerId);
      expect(t.planLimits.refundAiQuota).toHaveBeenCalledWith(ownerId);
    });

    it('does not charge a replayed confirmation', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.conversationService.findProposalBinding.mockResolvedValue({
        turnIndex: 2,
        argsHash: null,
        recipeHash: null,
        riskLevel: null,
        expiresAt: null,
        actionStatus: 'applied',
        action: { actionId: randomUUID(), tool: 'price_update' },
      });

      await t.service.execute(ownerId, {
        tool: 'price_update',
        args: { itemIds: [itemA], percent: 10, direction: 'increase' },
        confirmation: true,
        conversationId,
        actionId: randomUUID(),
      } as never);

      expect(t.planLimits.consumeAiQuota).not.toHaveBeenCalled();
      expect(t.planLimits.refundAiQuota).not.toHaveBeenCalled();
    });

    it('does not charge a refused confirmation', async () => {
      const t = setup();
      restoreAll = t.restore;

      await expect(
        t.service.execute(ownerId, {
          tool: 'price_update',
          args: { itemIds: [itemA], percent: 10, direction: 'increase' },
          confirmation: false,
          conversationId,
        } as never),
      ).rejects.toThrow('assistant.confirmation_required');

      expect(t.planLimits.consumeAiQuota).not.toHaveBeenCalled();
    });
  });

  describe('name resolution (W0-11)', () => {
    it('resolves a menu item name to an owned id before writing the draft', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('price_update', {
            itemName: 'لاته',
            percent: 10,
            direction: 'increase',
          }),
        ),
      );
      t.menuRepository.findMenuById.mockResolvedValue({
        id: menuId,
        userId: ownerId,
        name: 'منوی کافه',
        categories: [
          {
            id: categoryId,
            name: 'نوشیدنی',
            translations: [],
            items: [{ ...menuItem(itemA, 'لاته', 100000), translations: [] }],
          },
        ],
      } as never);
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'لاته', 100000),
      );

      const reply = await t.service.message(ownerId, {
        prompt: 'لاته',
      } as never);

      expect(reply.action?.args.itemIds).toEqual([itemA]);
      expect(reply.action?.args.itemName).toBeUndefined();
      expect(reply.action?.tool).toBe('price_update');
    });

    it('asks which candidate an ambiguous name means, with no draft and no write', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('stock_adjust', {
            itemName: 'چای',
            delta: -2,
            unit: 'kg',
          }),
        ),
      );
      t.inventoryService.listItems.mockResolvedValue({
        items: [
          { _id: itemA, name: 'چای' },
          { _id: itemB, name: 'چای' },
        ],
        total: 2,
      });

      const reply = await t.service.message(ownerId, {
        prompt: 'چای',
      } as never);

      // The clarification is the answer: both owned candidates, by id and
      // label, and the translated question the owner already knows.
      expect(reply.text).toBe(t.i18n.t('assistant.ambiguous_target'));
      expect(reply.clarification?.options).toEqual([
        { id: itemA, label: 'چای' },
        { id: itemB, label: 'چای' },
      ]);
      expect(reply.clarification?.expiresAt).toEqual(expect.any(String));
      // No proposal and no write: the ambiguous name never reached a builder.
      expect(reply.action).toBeUndefined();
      expect(reply.report).toBeUndefined();
      expect(t.inventoryService.adjust).not.toHaveBeenCalled();
      expect(t.conversationService.markAction).not.toHaveBeenCalled();
      expect(t.conversationService.claimAction).not.toHaveBeenCalled();
      // One question turn and one clarification turn, neither carrying an
      // action the owner could confirm by mistake.
      const turns = t.conversationService.appendTurn.mock.calls.map(
        (call) => (call as unknown[])[2] as Record<string, unknown>,
      );
      expect(turns).toHaveLength(2);
      expect(turns[1]).toEqual(
        expect.objectContaining({
          role: 'assistant',
          text: t.i18n.t('assistant.ambiguous_target'),
        }),
      );
      expect(turns[1].action).toBeUndefined();
      // The model was asked once; no tool ran, so no second round trip.
      expect(t.fetch).toHaveBeenCalledTimes(1);
    });

    it('reports a name with no owned match as not found', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(toolReply('recipe_lookup', { itemName: 'کیکی که نیست' })),
      );

      await expect(
        t.service.message(ownerId, { prompt: 'رسپی' } as never),
      ).rejects.toThrow('assistant.target_not_found');
      expect(t.itemRepository.findOwnedItemById).not.toHaveBeenCalled();
    });

    it('refuses more targets than the confirmation card can show', async () => {
      const t = setup();
      restoreAll = t.restore;
      const itemIds = Array.from({ length: 21 }, () => randomUUID());
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('price_update', {
            itemIds,
            percent: 10,
            direction: 'increase',
          }),
        ),
      );

      await expect(
        t.service.message(ownerId, { prompt: 'همه' } as never),
      ).rejects.toThrow('assistant.too_many_targets');
      expect(t.menuService.repriceItems).not.toHaveBeenCalled();
    });

    it('answers a tool blocked by the plan in prose, not a 403', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(toolReply('stock_audit', {})));
      t.reportsService.getOverview.mockRejectedValue(
        new PlanLimitExceededException('plus'),
      );

      const reply = await t.service.message(ownerId, {
        prompt: 'موجودی',
      } as never);

      expect(reply.text).toBe(t.i18n.t('assistant.tool_not_available_on_plan'));
      expect(reply.report).toBeUndefined();
      expect(reply.action).toBeUndefined();
    });
  });

  describe('inventory_search', () => {
    it('answers with the pantry rows and their own units', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(toolReply('inventory_search', {})));
      t.inventoryService.listItems.mockResolvedValue({
        items: [
          {
            _id: inventoryItemId,
            name: 'برنج',
            currentStock: 4000,
            minStock: 500,
            baseUnit: 'g',
          },
          {
            _id: randomUUID(),
            name: 'گوشت',
            currentStock: 200,
            minStock: 1000,
            baseUnit: 'g',
          },
        ],
        total: 2,
      });

      const result = await t.service.message(ownerId, {
        prompt: 'انبار',
      } as never);

      expect(result.report?.title).toBe('جست‌وجوی انبار');
      expect(result.report?.metrics[0].value).toBe('2');
      // One of the two rows is at or under its reorder point.
      expect(result.report?.metrics[1].value).toBe('1');
      const labels = result.report?.rows?.map((r) => r.label);

      expect(labels).toEqual(['برنج', 'گوشت']);
      expect(t.inventoryService.listItems).toHaveBeenCalledWith(
        ownerId,
        expect.objectContaining({ includeInactive: false }),
      );
    });

    it('walks every pantry page instead of capping the card at the first one', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(toolReply('inventory_search', {})));
      t.inventoryService.listItems
        .mockResolvedValueOnce({
          items: [
            {
              _id: itemA,
              name: 'برنج',
              currentStock: 2,
              minStock: 5,
              baseUnit: 'kg',
            },
          ],
          total: 3,
        })
        .mockResolvedValueOnce({
          items: [
            {
              _id: itemB,
              name: 'روغن',
              currentStock: 4,
              minStock: 1,
              baseUnit: 'lit',
            },
            {
              _id: inventoryItemId,
              name: 'چای',
              currentStock: 1,
              minStock: 2,
              baseUnit: 'kg',
            },
          ],
          total: 3,
        });

      const result = await t.service.message(ownerId, {
        prompt: 'انبار',
      } as never);

      expect(result.report?.metrics[0].value).toBe('3');
      expect(result.report?.rows?.map((row) => row.label)).toEqual([
        'برنج',
        'روغن',
        'چای',
      ]);
      expect(result.report?.truncated).toBeUndefined();
      expect(t.inventoryService.listItems).toHaveBeenCalledTimes(2);
    });

    it('stores a capped summary for a huge pantry instead of one row per item', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(toolReply('inventory_search', {})));
      // 5000 rows; the first 500 are at or under their reorder point.
      const pantry = Array.from({ length: 5000 }, (_, index) => ({
        _id: randomUUID(),
        name: `ماده ${index}`,
        currentStock: index < 500 ? 1 : 100,
        minStock: 5,
        baseUnit: 'g',
      }));
      t.inventoryService.listItems.mockImplementation(
        (_userId: string, query: { pageNumber: number; pageSize: number }) => {
          const start = (query.pageNumber - 1) * query.pageSize;
          return Promise.resolve({
            items: pantry.slice(start, start + query.pageSize),
            total: pantry.length,
          });
        },
      );

      const result = await t.service.message(ownerId, {
        prompt: 'انبار',
      } as never);

      // The metrics describe the whole pantry...
      expect(result.report?.metrics.map((metric) => metric.value)).toEqual([
        '5,000',
        '500',
      ]);
      // ...but the card keeps a bounded number of rows and says so.
      expect(result.report?.rows).toHaveLength(INVENTORY_SEARCH_ROW_LIMIT);
      expect(result.report?.truncated).toBe(true);
      expect(result.report?.totalRows).toBe(5000);
      // The flag is exposed, but this is a clipped card, not the step cap, so
      // the answer must not claim the tool loop was capped.
      expect(result.truncated).toBe(true);
      expect(result.text).not.toContain(ASSISTANT_LOOP_TRUNCATED_NOTE);
      // The footer prints raw counts (no thousands separator) and the slice.
      expect(result.report?.footer).toContain('5000 قلم');
      expect(result.report?.footer).toContain('500 مورد');
      expect(result.report?.footer).toContain('فقط 50 ردیف از 5000');
      // Every page was counted, ten pages of five hundred.
      expect(t.inventoryService.listItems).toHaveBeenCalledTimes(10);
      // What is stored on the turn is the capped card, not the pantry.
      const stored = (
        t.conversationService.appendTurn.mock.calls[1] as unknown[]
      )[2] as { report: unknown };
      expect(JSON.stringify(stored.report).length).toBeLessThan(200_000);
    });

    it('never writes anything while searching the pantry', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(toolReply('inventory_search', {})));
      t.inventoryService.listItems.mockResolvedValue({
        items: [
          {
            _id: inventoryItemId,
            name: 'برنج',
            currentStock: 4000,
            minStock: 500,
            baseUnit: 'g',
          },
        ],
        total: 1,
      });

      await t.service.message(ownerId, { prompt: 'انبار' } as never);

      expect(t.itemRepository.createItem).not.toHaveBeenCalled();
      expect(t.recipeService.upsertRecipe).not.toHaveBeenCalled();
    });

    it('says the pantry is empty instead of rendering a card with no rows', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(toolReply('inventory_search', {})));
      t.inventoryService.listItems.mockResolvedValue({ items: [], total: 0 });

      await expect(
        t.service.message(ownerId, { prompt: 'انبار' } as never),
      ).rejects.toThrow('assistant.no_items_yet');
    });

    it('renders an empty card when a filtered search simply matched nothing', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(toolReply('inventory_search', { search: 'زعفران' })),
      );
      t.inventoryService.listItems.mockResolvedValue({ items: [], total: 0 });

      const result = await t.service.message(ownerId, {
        prompt: 'زعفران داری؟',
      } as never);

      // Nothing matched is an answer, not an empty pantry: the pantry exists.
      expect(result.report?.metrics[0].value).toBe('0');
    });
  });

  describe('large catalog bounds (#22)', () => {
    /** A category bigger than a confirmation card can ever show. */
    function bigCategory(count: number) {
      return Array.from({ length: count }, (_, index) => ({
        id: randomUUID(),
        name: `آیتم ${index}`,
        price: 100000,
        translations: [],
      }));
    }

    function withBigCategory(
      t: ReturnType<typeof setup>,
      items: ReturnType<typeof bigCategory>,
    ) {
      t.menuRepository.findMenuById.mockResolvedValue({
        id: menuId,
        userId: ownerId,
        name: 'منوی کافه',
        categories: [{ id: categoryId, name: 'نوشیدنی‌ها', items }],
      } as never);
      t.itemRepository.findOwnedItemById.mockImplementation(
        (_userId: string, id: string) => {
          const row = items.find((item) => item.id === id);
          return Promise.resolve(
            row ? menuItem(row.id, row.name, row.price) : null,
          );
        },
      );
    }

    it('resolves only a card of targets before pricing a huge category', async () => {
      const t = setup();
      restoreAll = t.restore;
      const items = bigCategory(200);
      withBigCategory(t, items);
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('price_update', {
            categoryId,
            percent: 10,
            direction: 'increase',
          }),
        ),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'همه را گران کن',
      } as never);

      // 200 targets, but only the 20 the card can show are ever hydrated.
      expect(t.itemRepository.findOwnedItemById).toHaveBeenCalledTimes(200);
      expect(result.action?.changes).toHaveLength(20);
      expect(
        t.itemRepository.findOwnedItemById.mock.calls.map(
          (call) => (call as unknown[])[1],
        ),
      ).toEqual(items.map((item) => item.id));
      // A draft writes nothing.
      expect(t.menuService.repriceItems).not.toHaveBeenCalled();
    });

    it('hydrates and writes only a card of a huge category on execute', async () => {
      const t = setup();
      restoreAll = t.restore;
      const items = bigCategory(200);
      withBigCategory(t, items);

      await executeConfirmed(t, {
        tool: 'price_update',
        args: { categoryId, percent: 10, direction: 'increase' },
        confirmation: true,
      } as never);

      expect(t.itemRepository.findOwnedItemById).toHaveBeenCalledTimes(200);
      expect(t.menuService.repriceItems).toHaveBeenCalledWith(
        ownerId,
        items.slice(0, 20).map((item) => ({
          itemId: item.id,
          price: 110000,
        })),
      );
    });
  });

  describe('recipe_lookup', () => {
    function withRecipe(t: ReturnType<typeof setup>) {
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );
      t.recipeService.getRecipeByMenuItem.mockResolvedValue({
        recipe: {
          ingredients: [
            {
              inventoryItemId,
              qty: 150,
              unit: 'g',
            },
          ],
        },
        ingredients: [
          {
            inventoryItemId: inventoryItemId,
            name: 'گوشت',
            qtyBase: 150,
            totalCost: 0,
            feasible: true,
            availableQty: 5000,
          },
        ],
      });
      t.recipeService.getRecipeCost.mockResolvedValue({
        menuItemId: itemA,
        version: 1,
        quantity: 1,
        lines: [
          {
            inventoryItemId: inventoryItemId,
            name: 'گوشت',
            qtyBase: 150,
            totalCost: 45000,
            feasible: true,
            availableQty: 5000,
          },
        ],
        totalCost: 45000,
      });
    }

    it('answers with the stored ingredients and their live FIFO cost', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(toolReply('recipe_lookup', { menuItemId: itemA })),
      );
      withRecipe(t);

      const result = await t.service.message(ownerId, {
        prompt: 'رسپی برگر',
      } as never);

      expect(t.recipeService.getRecipeCost).toHaveBeenCalledWith(
        ownerId,
        itemA,
        1,
      );
      expect(result.report?.metrics.map((m) => m.value)).toEqual([
        'دارد',
        '1',
        '45,000',
      ]);
      // The cook's own quantity and unit, not the converted base-unit number.
      expect(result.report?.rows?.[0]).toEqual({
        label: 'گوشت',
        value: '150 g',
        share: 100,
      });
      expect(result.action).toBeUndefined();
    });

    it('says an item with no recipe is not found', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(toolReply('recipe_lookup', { menuItemId: itemA })),
      );
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );
      t.recipeService.getRecipeByMenuItem.mockResolvedValue(null);

      await expect(
        t.service.message(ownerId, { prompt: 'رسپی برگر' } as never),
      ).rejects.toThrow('assistant.recipe_not_found');
    });

    it('reports another owner item as having no recipe rather than reading it', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(toolReply('recipe_lookup', { menuItemId: itemA })),
      );
      t.itemRepository.findOwnedItemById.mockResolvedValue(null);

      await expect(
        t.service.message(ownerId, { prompt: 'رسپی برگر' } as never),
      ).rejects.toThrow(NotFoundException);
      // A foreign id is never even looked up in the recipe tables.
      expect(t.recipeService.getRecipeByMenuItem).not.toHaveBeenCalled();
      expect(t.recipeService.getRecipeCost).not.toHaveBeenCalled();
    });
  });

  describe('theme_suggest', () => {
    it('recommends the theme the owner named', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(toolReply('theme_suggest', { cuisine: 'کافه تیره و لوکس' })),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'یک قالب پیشنهاد بده',
      } as never);

      // Metrics follow `MENU_THEMES` order: classic, midnight, garden, ….
      expect(result.report?.metrics[1].delta).toBe('پیشنهاد');
      expect(result.report?.footer).toContain('نیمه‌شب');
      expect(result.action).toBeUndefined();
    });

    it('recommends a theme added after classic by its own words', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('theme_suggest', {
            cuisine: 'غذای دریایی',
            style: 'ماهی تازه',
          }),
        ),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'یک قالب پیشنهاد بده',
      } as never);

      // Metrics follow `MENU_THEMES` order, so ocean is the fourth entry.
      expect(result.report?.metrics[3].delta).toBe('پیشنهاد');
      expect(result.action).toBeUndefined();
    });

    it('falls back to the product default rather than guessing', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(toolReply('theme_suggest', { cuisine: 'fusion' })),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'یک قالب پیشنهاد بده',
      } as never);

      expect(result.report?.metrics[0].delta).toBe('پیشنهاد');
      expect(result.report?.footer).toContain('کلاسیک');
      // A recommendation changes nothing: `theme_apply` is the only writer.
      expect(t.menuService.updateMenu).not.toHaveBeenCalled();
    });
  });

  describe('menu_item recipe proposal', () => {
    const propose = {
      categoryId,
      name: 'کیک شکلاتی',
      price: 90000,
      recipe: {
        suggested: true,
        reason: 'همه مواد اولیه در انبار موجود است.',
        ingredients: [
          { name: 'برنج', qty: 200, unit: 'g' },
          { name: 'خامه', qty: 100, unit: 'ml' },
        ],
      },
    };

    function withProposal(t: ReturnType<typeof setup>) {
      t.menuRepository.findMenuById.mockResolvedValue(
        menuTree(ownerId, [[categoryId, 'دسرها']]),
      );
      t.fetch.mockResolvedValue(jsonReply(toolReply('menu_item', propose)));
    }

    it('resolves an ingredient the pantry already holds', async () => {
      const t = setup();
      restoreAll = t.restore;
      withProposal(t);
      t.inventoryService.listItems.mockResolvedValue({
        items: [
          {
            _id: inventoryItemId,
            // Stored with padding: the match is on the trimmed name.
            name: '  برنج  ',
            currentStock: 4000,
            minStock: 500,
            baseUnit: 'g',
          },
        ],
        total: 1,
      });

      const result = await t.service.message(ownerId, {
        prompt: 'یک کیک اضافه کن',
      } as never);

      expect(result.action?.recipe?.ingredients[0]).toEqual({
        name: 'برنج',
        qty: 200,
        unit: 'g',
        matched: true,
        inventoryItemId,
        currentStock: 4000,
        baseUnit: 'g',
        unitPrice: 0,
      });
    });

    it('leaves a name it cannot resolve unresolved rather than rejecting it', async () => {
      const t = setup();
      restoreAll = t.restore;
      withProposal(t);
      t.inventoryService.listItems.mockResolvedValue({
        items: [
          {
            _id: inventoryItemId,
            name: 'برنج',
            currentStock: 4000,
            minStock: 500,
            baseUnit: 'g',
          },
        ],
        total: 1,
      });

      const result = await t.service.message(ownerId, {
        prompt: 'یک کیک اضافه کن',
      } as never);

      // The owner, not the model, decides whether this name becomes a row.
      expect(result.action?.recipe?.ingredients[1]).toEqual({
        name: 'خامه',
        qty: 100,
        unit: 'ml',
        matched: false,
        inventoryItemId: null,
        currentStock: 0,
        baseUnit: '',
        unitPrice: 0,
      });
      expect(t.itemRepository.createItem).not.toHaveBeenCalled();
    });

    it('reads the pantry once for a whole recipe, never once per ingredient', async () => {
      const t = setup();
      restoreAll = t.restore;
      withProposal(t);
      t.inventoryService.listItems.mockResolvedValue({ items: [], total: 0 });

      await t.service.message(ownerId, { prompt: 'یک کیک اضافه کن' } as never);

      expect(t.inventoryService.listItems).toHaveBeenCalledTimes(1);
    });

    it('echoes the propose payload verbatim, inventing no owner answer', async () => {
      const t = setup();
      restoreAll = t.restore;
      withProposal(t);
      t.inventoryService.listItems.mockResolvedValue({ items: [], total: 0 });

      const result = await t.service.message(ownerId, {
        prompt: 'یک کیک اضافه کن',
      } as never);

      // `create`, `inventoryItemId` and `createIfMissing` are the OWNER's
      // answers. Putting any of them here would let the proposal confirm itself.
      expect(result.action?.args).toEqual(propose);
      expect(Object.keys(result.action?.args.recipe as object)).toEqual([
        'suggested',
        'reason',
        'ingredients',
      ]);
    });

    it('appends the recipe row last on the confirmation card', async () => {
      const t = setup();
      restoreAll = t.restore;
      withProposal(t);
      t.inventoryService.listItems.mockResolvedValue({ items: [], total: 0 });

      const result = await t.service.message(ownerId, {
        prompt: 'یک کیک اضافه کن',
      } as never);

      expect(result.action?.changes.map((row) => row.label)).toEqual([
        'نام',
        'قیمت',
        'دسته‌بندی',
        'رسپی',
      ]);
    });

    it('carries no recipe block when the proposal had no recipe', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.menuRepository.findMenuById.mockResolvedValue(
        menuTree(ownerId, [[categoryId, 'دسرها']]),
      );
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('menu_item', { categoryId, name: 'کیک', price: 90000 }),
        ),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'یک کیک اضافه کن',
      } as never);

      expect(result.action?.recipe).toBeUndefined();
      // No recipe to resolve means no pantry read at all.
      expect(t.inventoryService.listItems).not.toHaveBeenCalled();
    });
  });

  describe('menu_item recipe execution', () => {
    const base = { categoryId, name: 'کیک شکلاتی', price: 90000 };

    function withCategory(t: ReturnType<typeof setup>) {
      t.menuRepository.findMenuById.mockResolvedValue(
        menuTree(ownerId, [[categoryId, 'دسرها']]),
      );
    }

    it('creates the item first, then writes the whole recipe in one call', async () => {
      const t = setup();
      restoreAll = t.restore;
      withCategory(t);

      await executeConfirmed(t, {
        tool: 'menu_item',
        args: {
          ...base,
          recipe: {
            create: true,
            ingredients: [
              { name: 'برنج', qty: 200, unit: 'g', inventoryItemId },
              { name: 'خامه', qty: 100, unit: 'ml', createIfMissing: true },
            ],
          },
        },
        confirmation: true,
      } as never);

      const order = [
        t.menuService.createItemCore.mock.invocationCallOrder[0],
        t.recipeService.upsertRecipe.mock.invocationCallOrder[0],
      ];

      // A recipe has no `menuItemId` to hang off before the item exists.
      expect(order[0]).toBeLessThan(order[1]);
      expect(t.auditService.record).toHaveBeenCalledTimes(3);
      expect(t.auditService.record).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          action: 'assistant.recipe_upsert',
          targetType: 'assistant',
          targetId: createdMenuItemId,
        }),
      );
      expect(t.recipeService.upsertRecipe).toHaveBeenCalledTimes(1);
      expect(t.recipeService.upsertRecipe).toHaveBeenCalledWith(ownerId, {
        menuItemId: createdMenuItemId,
        ingredients: [
          { inventoryItemId, qty: 200, unit: 'g' },
          { inventoryItemId: createdIngredientId, qty: 100, unit: 'ml' },
        ],
        notes: '',
      });
      // Only the ingredient the owner approved for creation is created.
      expect(t.inventoryService.createItem).toHaveBeenCalledTimes(1);
      expect(t.inventoryService.createItem).toHaveBeenCalledWith(ownerId, {
        name: 'خامه',
        unit: 'ml',
      });
    });

    it('creates the item alone when the owner declined the recipe', async () => {
      const t = setup();
      restoreAll = t.restore;
      withCategory(t);

      await executeConfirmed(t, {
        tool: 'menu_item',
        args: {
          ...base,
          recipe: {
            create: false,
            ingredients: [
              { name: 'برنج', qty: 200, unit: 'g', createIfMissing: true },
            ],
          },
        },
        confirmation: true,
      } as never);

      expect(t.menuService.createItemCore).toHaveBeenCalledTimes(1);
      expect(t.inventoryService.createItem).not.toHaveBeenCalled();
      expect(t.recipeService.upsertRecipe).not.toHaveBeenCalled();
    });

    it('writes no recipe at all when the proposal carried none', async () => {
      const t = setup();
      restoreAll = t.restore;
      withCategory(t);

      await executeConfirmed(t, {
        tool: 'menu_item',
        args: base,
        confirmation: true,
      } as never);

      expect(t.menuService.createItemCore).toHaveBeenCalledTimes(1);
      expect(t.recipeService.upsertRecipe).not.toHaveBeenCalled();
    });

    it('refuses an ingredient the owner neither resolved nor approved, before writing the recipe', async () => {
      const t = setup();
      restoreAll = t.restore;
      withCategory(t);

      const result = await executeConfirmed(t, {
        tool: 'menu_item',
        args: {
          ...base,
          recipe: {
            create: true,
            ingredients: [
              { name: 'برنج', qty: 200, unit: 'g', createIfMissing: false },
            ],
          },
        },
        confirmation: true,
      } as never);

      // The item stands and is traceable; the missing ingredient is reported
      // as a partial result, never as a false success.
      expect(result.ok).toBe(false);
      expect(result.partial).toEqual({
        step: 'recipe',
        itemId: createdMenuItemId,
      });
      expect(t.auditService.record).toHaveBeenCalledTimes(1);
      // The whole point of resolving first: no partial recipe is ever stored.
      expect(t.recipeService.upsertRecipe).not.toHaveBeenCalled();
      expect(t.inventoryService.createItem).not.toHaveBeenCalled();
    });

    it('reports another owner ingredient as absent and writes no recipe', async () => {
      const t = setup();
      restoreAll = t.restore;
      withCategory(t);
      t.inventoryService.getItemDetail.mockRejectedValue(
        new NotFoundException('inventory.item_not_found'),
      );

      const result = await executeConfirmed(t, {
        tool: 'menu_item',
        args: {
          ...base,
          recipe: {
            create: true,
            ingredients: [
              { name: 'برنج', qty: 200, unit: 'g', inventoryItemId },
            ],
          },
        },
        confirmation: true,
      } as never);

      expect(result.ok).toBe(false);
      expect(result.partial).toEqual({
        step: 'recipe',
        itemId: createdMenuItemId,
      });
      expect(t.auditService.record).toHaveBeenCalledTimes(1);
      expect(t.recipeService.upsertRecipe).not.toHaveBeenCalled();
    });

    it('never lets a model confirm its own recipe', async () => {
      const t = setup();
      restoreAll = t.restore;

      // `create` is an owner answer, so it is not in the propose shape the
      // model may publish — echoing it back is a 400.
      await expect(
        executeConfirmed(t, {
          tool: 'menu_item',
          args: {
            ...base,
            recipe: { suggested: true, ingredients: [] },
          },
          confirmation: true,
        } as never),
      ).rejects.toThrow('assistant.invalid_tool_args');
      expect(t.itemRepository.createItem).not.toHaveBeenCalled();
    });
  });

  describe('menu and inventory writes', () => {
    it('creates a menu through the menu module, so the slug and the plan gate are its own', async () => {
      const t = setup();
      restoreAll = t.restore;

      await executeConfirmed(t, {
        tool: 'menu_create',
        args: { name: 'منوی صبحانه', theme: 'garden', description: 'صبحانه' },
        confirmation: true,
      } as never);

      expect(t.menuService.createMenu).toHaveBeenCalledWith(ownerId, {
        name: 'منوی صبحانه',
        theme: 'garden',
        description: 'صبحانه',
      });
      expect(t.menuRepository.findMenusByUserId).not.toHaveBeenCalled();
    });

    it('creates a category inside a menu this owner holds', async () => {
      const t = setup();
      restoreAll = t.restore;

      await executeConfirmed(t, {
        tool: 'category_create',
        args: { menuId, name: 'نوشیدنی‌ها' },
        confirmation: true,
      } as never);

      expect(t.menuService.getMenuById).toHaveBeenCalledWith(ownerId, menuId);
      expect(t.menuService.createCategory).toHaveBeenCalledWith(ownerId, {
        menuId,
        name: 'نوشیدنی‌ها',
      });
    });

    it('refuses a category in another owner menu as absent, never forbidden', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.menuService.getMenuById.mockRejectedValue(
        new NotFoundException('menu.menu_not_found'),
      );

      await expect(
        executeConfirmed(t, {
          tool: 'category_create',
          args: { menuId, name: 'نوشیدنی‌ها' },
          confirmation: true,
        } as never),
      ).rejects.toThrow(NotFoundException);
      expect(t.menuService.createCategory).not.toHaveBeenCalled();
    });

    it('tells an owner with no menu at all to create one first', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.menuService.getMenusByUserId.mockResolvedValue({ items: [], total: 0 });

      await expect(
        executeConfirmed(t, {
          tool: 'theme_apply',
          args: { menuId, theme: 'midnight' },
          confirmation: true,
        } as never),
      ).rejects.toThrow('assistant.no_menus_yet');
      expect(t.menuService.updateMenu).not.toHaveBeenCalled();
    });

    it('applies a theme through the menu module', async () => {
      const t = setup();
      restoreAll = t.restore;

      await executeConfirmed(t, {
        tool: 'theme_apply',
        args: { menuId, theme: 'midnight' },
        confirmation: true,
      } as never);

      expect(t.menuService.updateMenu).toHaveBeenCalledWith(ownerId, {
        id: menuId,
        theme: 'midnight',
      });
    });

    it('creates a pantry ingredient, leaving the unit derivation to the inventory module', async () => {
      const t = setup();
      restoreAll = t.restore;

      await executeConfirmed(t, {
        tool: 'inventory_create',
        args: { name: 'برنج', unit: 'kg', minStock: 2 },
        confirmation: true,
      } as never);

      expect(t.inventoryService.createItem).toHaveBeenCalledWith(ownerId, {
        name: 'برنج',
        unit: 'kg',
        minStock: 2,
      });
    });

    it('records a purchase at the price of one unit', async () => {
      const t = setup();
      restoreAll = t.restore;

      await executeConfirmed(t, {
        tool: 'stock_in',
        args: {
          itemId: inventoryItemId,
          qty: 5,
          unit: 'kg',
          unitPrice: 120000,
          batchNumber: 'B-1',
        },
        confirmation: true,
      } as never);

      expect(t.inventoryService.getItemDetail).toHaveBeenCalledWith(
        ownerId,
        inventoryItemId,
      );
      expect(t.inventoryService.stockIn).toHaveBeenCalledWith(ownerId, {
        itemId: inventoryItemId,
        qty: 5,
        unit: 'kg',
        unitPrice: 120000,
        batchNumber: 'B-1',
      });
    });

    it('reports another owner pantry row as absent and posts no receipt', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.inventoryService.getItemDetail.mockRejectedValue(
        new NotFoundException('inventory.item_not_found'),
      );

      await expect(
        executeConfirmed(t, {
          tool: 'stock_in',
          args: {
            itemId: inventoryItemId,
            qty: 5,
            unit: 'kg',
            unitPrice: 120000,
          },
          confirmation: true,
        } as never),
      ).rejects.toThrow('assistant.inventory_item_not_found');
      expect(t.inventoryService.stockIn).not.toHaveBeenCalled();
    });

    it('keeps the sign of a stock adjustment', async () => {
      const t = setup();
      restoreAll = t.restore;

      await executeConfirmed(t, {
        tool: 'stock_adjust',
        args: {
          itemId: inventoryItemId,
          delta: -2,
          unit: 'kg',
          notes: 'ضایعات',
        },
        confirmation: true,
      } as never);

      // Negative removes; the sign is the whole meaning of `delta`.
      expect(t.inventoryService.adjust).toHaveBeenCalledWith(ownerId, {
        itemId: inventoryItemId,
        delta: -2,
        unit: 'kg',
        notes: 'ضایعات',
      });
    });

    it.each([
      {
        tool: 'menu_create',
        args: { name: 'منوی صبحانه' },
        action: 'assistant.menu_create',
        targetType: 'menu',
      },
      {
        tool: 'category_create',
        args: { menuId, name: 'نوشیدنی‌ها' },
        action: 'assistant.category_create',
        targetType: 'category',
      },
      {
        tool: 'theme_apply',
        args: { menuId, theme: 'midnight' },
        action: 'assistant.theme_apply',
        targetType: 'menu',
      },
      {
        tool: 'inventory_create',
        args: { name: 'برنج', unit: 'kg' },
        action: 'assistant.inventory_create',
        targetType: 'inventory',
      },
      {
        tool: 'stock_in',
        args: { itemId: inventoryItemId, qty: 5, unit: 'kg', unitPrice: 1000 },
        action: 'assistant.stock_in',
        targetType: 'inventory',
      },
      {
        tool: 'stock_adjust',
        args: { itemId: inventoryItemId, delta: 2, unit: 'kg' },
        action: 'assistant.stock_adjust',
        targetType: 'inventory',
      },
    ])('records one audit for $tool', async (testCase) => {
      const t = setup();
      restoreAll = t.restore;

      await executeConfirmed(t, {
        tool: testCase.tool,
        args: testCase.args,
        confirmation: true,
      } as never);

      expect(t.auditService.record).toHaveBeenCalledTimes(1);
      expect(t.auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: ownerId,
          action: testCase.action,
          targetType: testCase.targetType,
          details: expect.objectContaining({
            source: 'assistant',
          }) as unknown as Record<string, unknown>,
        }),
      );
    });
  });

  describe('stored conversation', () => {
    it('returns the thread id on both routes', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(proseReply('ok')));
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );

      const asked = await t.service.message(ownerId, {
        prompt: 'سلام',
      } as never);
      const applied = await executeConfirmed(t, {
        tool: 'price_update',
        args: { itemIds: [itemA], percent: 10, direction: 'increase' },
        confirmation: true,
      } as never);

      expect(asked.conversationId).toBe(conversationId);
      expect(applied.conversationId).toBe(conversationId);
    });

    it('opens a thread when the request named none', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(proseReply('ok')));

      await t.service.message(ownerId, { prompt: 'سلام' } as never);

      expect(t.conversationService.ensure).toHaveBeenCalledWith(
        ownerId,
        undefined,
      );
    });

    it('appends the question and the answer, with the card the owner saw', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(toolReply('stock_audit', {})));

      await t.service.message(ownerId, { prompt: 'موجودی' } as never);

      const turns = t.conversationService.appendTurn.mock.calls.map(
        (call) => (call as unknown[])[2] as Record<string, unknown>,
      );
      expect(turns[0]).toEqual({ role: 'user', text: 'موجودی' });
      expect(turns[1].role).toBe('assistant');
      // Stored as rendered, so a reloaded thread cannot disagree with what the
      // owner already read.
      expect(turns[1].report).toBeDefined();
      expect(turns[1].action).toBeUndefined();
    });

    it('stores no turn at all when the month quota is spent', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(proseReply('ok')));
      t.planLimits.consumeAiQuota.mockRejectedValue(
        new ForbiddenException('subscription.ai_quota_exhausted'),
      );

      await expect(
        t.service.message(ownerId, { prompt: 'سلام' } as never),
      ).rejects.toThrow(ForbiddenException);
      expect(t.fetch).not.toHaveBeenCalled();
      expect(t.conversationService.appendTurn).not.toHaveBeenCalled();
    });

    it('marks the stored turn applied, on the index it actually landed on', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );

      await executeConfirmed(t, {
        tool: 'price_update',
        args: { itemIds: [itemA], percent: 10, direction: 'increase' },
        confirmation: true,
      } as never);

      const stored = (
        t.conversationService.appendTurn.mock.calls[0] as unknown[]
      )[2] as { action: unknown };
      expect(stored.action).toEqual({
        tool: 'price_update',
        args: { itemIds: [itemA], percent: 10, direction: 'increase' },
      });
      expect(t.conversationService.markAction).toHaveBeenCalledWith(
        ownerId,
        conversationId,
        0,
        'applied',
      );
      // The proposal turn itself must be settled: a stale claim that recovery
      // released later must never make this write executable a second time.
      expect(t.conversationService.commitAction).toHaveBeenCalledWith(
        ownerId,
        conversationId,
        0,
      );
    });

    it('records nothing about a write that never happened', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.itemRepository.findOwnedItemById.mockResolvedValue(null);

      await expect(
        executeConfirmed(t, {
          tool: 'price_update',
          args: { itemIds: [itemA], percent: 10, direction: 'increase' },
          confirmation: true,
        } as never),
      ).rejects.toThrow(NotFoundException);
      // An «applied» badge over a change that did not happen is exactly what
      // `actionStatus` exists to prevent.
      expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
      expect(t.conversationService.appendTurn).not.toHaveBeenCalled();
      expect(t.conversationService.markAction).not.toHaveBeenCalled();
    });
  });

  describe('honest snapshot (W0-14)', () => {
    function setupWithSnapshot(snapshot: unknown) {
      const t = setup();
      const contextService = {
        getSnapshot: jest.fn().mockResolvedValue(snapshot),
      };
      const withCache = new AssistantService(
        t.config as never,
        t.i18n as never,
        t.orderService as never,
        t.inventoryService as never,
        t.itemRepository as never,
        t.menuRepository as never,
        t.planLimits as never,
        t.conversationService as never,
        t.menuService as never,
        t.recipeService as never,
        contextService as never,
        t.auditService as never,
        t.reportsService as never,
      );
      return { ...t, contextService, service: withCache };
    }

    const snapshot = {
      items: [
        {
          itemId: itemA,
          name: 'برگر',
          categoryId,
          categoryName: 'نوشیدنی‌ها',
        },
      ],
      builtAt: new Date().toISOString(),
    };

    it('prices a price_update draft from the live row, never from a snapshot or a stale number', async () => {
      const t = setupWithSnapshot(snapshot);
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('price_update', {
            itemIds: [itemA],
            percent: 15,
            direction: 'increase',
          }),
        ),
      );
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 120000),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'قیمت برگر',
      } as never);

      expect(result.action?.changes).toEqual([
        { label: 'برگر', from: '120,000', to: '138,000' },
      ]);
      // W0-14: a cached price is never the source of a confirmation card.
      expect(t.itemRepository.findOwnedItemById).toHaveBeenCalledWith(
        ownerId,
        itemA,
      );
      expect(t.contextService.getSnapshot).not.toHaveBeenCalled();
      expect(t.orderService.listOrders).not.toHaveBeenCalled();
    });

    it('retires the owner snapshot after a confirmed write (inventory has no cache of its own)', async () => {
      const t = setupWithSnapshot(snapshot);
      restoreAll = t.restore;
      const invalidate = jest.fn();
      Object.assign(t.contextService, { invalidate });
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );

      await executeConfirmed(t, {
        tool: 'price_update',
        args: { itemIds: [itemA], percent: 10, direction: 'increase' },
        confirmation: true,
      } as never);

      expect(invalidate).toHaveBeenCalledWith(ownerId);
    });

    it('serves a menu_item draft category name from the snapshot without a menu read', async () => {
      const t = setupWithSnapshot(snapshot);
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('menu_item', { categoryId, name: 'لاته', price: 60000 }),
        ),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'آیتم جدید',
      } as never);

      expect(result.action?.tool).toBe('menu_item');
      expect(result.action?.description).toContain('نوشیدنی‌ها');
      expect(t.menuRepository.findMenusByUserId).not.toHaveBeenCalled();
      expect(t.menuRepository.findMenuById).not.toHaveBeenCalled();
    });

    it('falls back to live rows when the snapshot does not hold the id', async () => {
      const t = setupWithSnapshot({
        items: [],
        builtAt: new Date().toISOString(),
      });
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('price_update', {
            itemIds: [itemA],
            percent: 10,
            direction: 'increase',
          }),
        ),
      );
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );

      const result = await t.service.message(ownerId, {
        prompt: 'قیمت برگر',
      } as never);

      expect(result.action?.changes).toEqual([
        { label: 'برگر', from: '100,000', to: '110,000' },
      ]);
      expect(t.itemRepository.findOwnedItemById).toHaveBeenCalled();
    });
  });

  describe('unified analytics chain (W0-05)', () => {
    it('keeps the revenue invariant from repository rows through ReportsService to the card', async () => {
      const now = new Date(2026, 9, 16, 12, 0, 0, 0);
      const rows = [
        {
          createdAt: new Date(2026, 9, 15, 12),
          total: 300000,
          discount: 0,
          paymentMethod: 'cash',
          type: 'dine_in',
          status: 'completed',
          customerPhone: '09120000000',
          customerName: 'علی',
        },
        {
          createdAt: new Date(2026, 9, 16, 12),
          total: 200000,
          discount: 0,
          paymentMethod: 'card',
          type: 'takeaway',
          status: 'completed',
          customerPhone: '09120000002',
          customerName: 'مریم',
        },
      ];
      const reportsRepository = {
        findOrdersInWindow: jest.fn().mockResolvedValue(rows),
        findItemLinesInWindow: jest.fn().mockResolvedValue([
          {
            nameSnapshot: 'برگر',
            qty: 1,
            lineTotal: 300000,
            menuItemId: null,
            categoryName: null,
          },
        ]),
        findInventoryItemNames: jest.fn().mockResolvedValue([]),
        findOwnerItems: jest.fn().mockResolvedValue([]),
      };
      const orderService = {
        getSummary: jest
          .fn()
          .mockResolvedValue({ revenue: { total: 9_999_999 } }),
        getTrend: jest.fn().mockResolvedValue({
          days: 7,
          from: '2026-10-10',
          to: '2026-10-16',
          points: [
            { date: '2026-10-15', orders: 1, revenue: 300000 },
            { date: '2026-10-16', orders: 1, revenue: 200000 },
          ],
          totals: { orders: 2, revenue: 500000 },
          previous: { orders: 1, revenue: 100000 },
        }),
      };
      const reports = new ReportsService(
        orderService as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        {} as never,
        reportsRepository as never,
        { assertFeatureAllowed: jest.fn() } as never,
      );

      const overview = await reports.getOverview(ownerId, {
        from: '2026-10-10',
        to: '2026-10-16',
        include: ['sales', 'breakdowns'],
      } as never);
      const trendSum = overview.sales!.trend.points.reduce(
        (sum, point) => sum + point.revenue,
        0,
      );
      const card = buildSalesReport(
        salesReportInputFromOverview(overview, 7, now),
      );

      expect(trendSum).toBe(500000);
      // The all-time summary in the SAME overview is a different number.
      expect(overview.sales!.summary.revenue.total).toBe(9_999_999);
      expect(card.metrics[0].value).toBe('500,000');
      expect(card.metrics[0].value).not.toBe('9,999,999');
      expect(card.generatedAt).toBe(now.toISOString());
      expect(reportsRepository.findOrdersInWindow).toHaveBeenCalledWith(
        ownerId,
        new Date(2026, 9, 10),
        new Date(2026, 9, 17),
      );
    });
  });

  describe('assistant module wiring (W0-05)', () => {
    it('imports ReportsModule for the analytics reads and keeps OrderModule for context', () => {
      const imports = Reflect.getMetadata(
        'imports',
        AssistantModule,
      ) as unknown[];

      expect(imports).toContain(ReportsModule);
      // The context snapshot still reads orders through the order module.
      expect(imports).toContain(OrderModule);
    });
  });

  describe('memory (#265)', () => {
    /** The extra system turn the memory of earlier turns produced, if any. */
    function memoryMessage(t: ReturnType<typeof setup>) {
      return posted(t.fetch).messages.find(
        (message) =>
          message.role === 'system' &&
          message.content.includes('Conversation memory'),
      );
    }

    it('reuses earlier-turn memory in the prompt of a follow-up', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.conversationService.readMemory.mockResolvedValue({
        turns: 2,
        lastIntent: 'recipe_lookup',
        entities: [{ kind: 'item', id: itemA, label: 'لاته' }],
        numbers: [{ label: 'هزینه هر پرس', value: '۱۲۰٬۰۰۰' }],
        truncated: false,
      });
      t.fetch.mockResolvedValue(
        jsonReply(proseReply('قیمتش ۱۲۰ هزار تومان است.')),
      );

      await t.service.message(ownerId, {
        prompt: 'قیمتش چنده؟',
        conversationId,
      } as never);

      // Memory is read for this thread, not for the owner in general.
      expect(t.conversationService.readMemory).toHaveBeenCalledWith(
        ownerId,
        conversationId,
      );
      const message = memoryMessage(t);
      expect(message?.content).toContain('لاته');
      expect(message?.content).toContain(itemA);
      expect(message?.content).toContain('recipe_lookup');
      // The owner's own words stay the last message the model reads.
      const messages = posted(t.fetch).messages;
      expect(messages[messages.length - 1]).toEqual({
        role: 'user',
        content: 'قیمتش چنده؟',
      });
    });

    it('exposes a truncated memory to the model', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.conversationService.readMemory.mockResolvedValue({
        turns: 9,
        lastIntent: 'price_update',
        entities: [],
        numbers: [],
        truncated: true,
      });
      t.fetch.mockResolvedValue(jsonReply(proseReply('ادامه می‌دهیم.')));

      await t.service.message(ownerId, { prompt: 'بعدش؟' } as never);

      expect(memoryMessage(t)?.content).toContain('dropped');
    });

    it('records the resolved id and intent after a successful tool turn', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(toolReply('recipe_lookup', { menuItemId: itemA })),
      );
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );
      t.recipeService.getRecipeByMenuItem.mockResolvedValue({
        recipe: { ingredients: [] },
        ingredients: [],
      });
      t.recipeService.getRecipeCost.mockResolvedValue({
        lines: [],
        totalCost: 0,
      });

      await t.service.message(ownerId, {
        prompt: 'رسپی برگر',
        conversationId,
      } as never);

      expect(t.conversationService.recordMemory).toHaveBeenCalledWith(
        ownerId,
        conversationId,
        expect.objectContaining({
          lastIntent: 'recipe_lookup',
        }),
      );
    });

    it('records an applied proposal so the next question can refer to it', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );

      await executeConfirmed(t, {
        tool: 'price_update',
        args: { itemIds: [itemA], percent: 10, direction: 'increase' },
        confirmation: true,
      } as never);

      expect(t.conversationService.recordMemory).toHaveBeenCalledWith(
        ownerId,
        conversationId,
        expect.objectContaining({
          lastIntent: 'price_update',
        }),
      );
    });

    it('leaves memory untouched when the turn fails', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockRejectedValue(new Error('network down'));

      await expect(
        t.service.message(ownerId, {
          prompt: 'سلام',
          conversationId,
        } as never),
      ).rejects.toThrow(BadGatewayException);

      // Nothing was answered, so nothing may be remembered as if it had been.
      expect(t.conversationService.recordMemory).not.toHaveBeenCalled();
    });

    it('still answers when memory cannot be read or written', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.conversationService.readMemory.mockRejectedValue(new Error('db down'));
      t.conversationService.recordMemory.mockRejectedValue(
        new Error('db down'),
      );
      t.fetch.mockResolvedValue(jsonReply(proseReply('سلام!')));

      const reply = await t.service.message(ownerId, {
        prompt: 'سلام',
        conversationId,
      } as never);

      // Both halves were attempted, and each failure was surfaced in the log
      // instead of being silently swallowed or failing the answer.
      expect(t.conversationService.readMemory).toHaveBeenCalled();
      expect(t.conversationService.recordMemory).toHaveBeenCalled();
      expect(t.warn).toHaveBeenCalledWith('Assistant memory read failed');
      expect(t.warn).toHaveBeenCalledWith('Assistant memory update failed');
      // Memory is an optimisation of the next prompt, never a precondition.
      expect(reply.text).toBe('سلام!');
    });
  });

  describe('bounded tool loop and grounding (#266)', () => {
    it('runs two read tools and cites both tool outputs', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch
        .mockResolvedValueOnce(
          jsonReply(
            toolReply('recipe_lookup', { menuItemId: itemA }, '', 'c1'),
          ),
        )
        .mockResolvedValueOnce(
          jsonReply(toolReply('inventory_search', {}, '', 'c2')),
        )
        .mockResolvedValueOnce(
          jsonReply(proseReply('رسپی و انبار آماده است.')),
        );
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );
      t.recipeService.getRecipeByMenuItem.mockResolvedValue({
        recipe: {
          ingredients: [{ inventoryItemId, qty: 150, unit: 'g' }],
        },
        ingredients: [
          { inventoryItemId, name: 'گوشت', qtyBase: 150, totalCost: 0 },
        ],
      });
      t.recipeService.getRecipeCost.mockResolvedValue({
        lines: [{ inventoryItemId, totalCost: 45000 }],
        totalCost: 45000,
      });
      t.inventoryService.listItems.mockResolvedValue({
        items: [
          {
            _id: inventoryItemId,
            name: 'گوشت',
            currentStock: 4000,
            minStock: 500,
            baseUnit: 'g',
          },
        ],
        total: 1,
      });

      const reply = await t.service.message(ownerId, {
        prompt: 'رسپی برگر و انبار',
      } as never);

      expect(reply.text).toBe('رسپی و انبار آماده است.');
      expect(reply.evidence?.map((entry) => entry.id)).toEqual(['e1', 'e2']);
      expect(reply.evidence?.map((entry) => entry.tool)).toEqual([
        'recipe_lookup',
        'inventory_search',
      ]);
      expect(reply.evidence?.[0]?.sourceIds).toEqual(
        expect.arrayContaining([itemA, inventoryItemId]),
      );
      expect(reply.evidence?.[1]?.sourceIds).toEqual([inventoryItemId]);
      expect(reply.grounding).toEqual({
        status: 'verified',
        numericCheck: 'passed',
        citationCheck: 'passed',
        evidenceCount: 2,
      });
      // The second upstream call carries the first tool result back as a
      // `role: 'tool'` message paired with the call it answers.
      const second = posted(t.fetch, 1).messages as unknown as {
        role: string;
        tool_call_id?: string;
      }[];
      expect(second[second.length - 1]).toEqual(
        expect.objectContaining({ role: 'tool', tool_call_id: 'c1' }),
      );
      // Two tools are still one AI request against the monthly quota.
      expect(t.planLimits.consumeAiQuota).toHaveBeenCalledTimes(1);
      expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
    });

    it('stops at the step cap and says the answer is truncated', async () => {
      const t = setup({ ...ENV, ASSISTANT_MAX_STEPS: '2' });
      restoreAll = t.restore;
      t.fetch
        .mockResolvedValueOnce(
          jsonReply(toolReply('sales_report', { days: 1 }, '', 'c1')),
        )
        .mockResolvedValueOnce(
          jsonReply(toolReply('sales_report', { days: 2 }, '', 'c2')),
        )
        .mockResolvedValueOnce(
          jsonReply(toolReply('sales_report', { days: 3 }, '', 'c3')),
        );

      const reply = await t.service.message(ownerId, {
        prompt: 'فروش',
      } as never);

      expect(reply.truncated).toBe(true);
      expect(reply.text).toContain(ASSISTANT_LOOP_TRUNCATED_NOTE);
      // Exactly the cap ran: the third tool call was never executed.
      expect(t.reportsService.getOverview).toHaveBeenCalledTimes(2);
      expect(reply.evidence).toHaveLength(2);
      expect(t.conversationService.appendTurn).toHaveBeenCalledTimes(2);
      expect(t.itemRepository.updateItem).not.toHaveBeenCalled();
    });

    it('stops on a repeated call instead of executing it twice', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(toolReply('sales_report', { days: 7 })),
      );

      const reply = await t.service.message(ownerId, {
        prompt: 'فروش',
      } as never);

      // The second identical answer cannot teach the model anything new.
      expect(t.reportsService.getOverview).toHaveBeenCalledTimes(1);
      expect(reply.evidence).toHaveLength(1);
      // A repeat is a stuck model, not the step cap: no truncation is claimed.
      expect(reply.truncated).toBeUndefined();
      expect(reply.text).not.toContain(ASSISTANT_LOOP_TRUNCATED_NOTE);
    });

    it('runs every tool call of one reply and answers each with its own id', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch
        .mockResolvedValueOnce(
          jsonReply(
            multiToolReply([
              { id: 'c1', name: 'recipe_lookup', args: { menuItemId: itemA } },
              { id: 'c2', name: 'inventory_search', args: {} },
            ]),
          ),
        )
        .mockResolvedValueOnce(jsonReply(proseReply('تمام شد.')));
      t.itemRepository.findOwnedItemById.mockResolvedValue(
        menuItem(itemA, 'برگر', 100000),
      );
      t.recipeService.getRecipeByMenuItem.mockResolvedValue({
        recipe: {
          ingredients: [{ inventoryItemId, qty: 150, unit: 'g' }],
        },
        ingredients: [
          { inventoryItemId, name: 'گوشت', qtyBase: 150, totalCost: 0 },
        ],
      });
      t.recipeService.getRecipeCost.mockResolvedValue({
        lines: [{ inventoryItemId, totalCost: 45000 }],
        totalCost: 45000,
      });
      t.inventoryService.listItems.mockResolvedValue({
        items: [
          {
            _id: inventoryItemId,
            name: 'گوشت',
            currentStock: 4000,
            minStock: 500,
            baseUnit: 'g',
          },
        ],
        total: 1,
      });

      const reply = await t.service.message(ownerId, {
        prompt: 'رسپی و انبار',
      } as never);

      expect(reply.evidence?.map((entry) => entry.tool)).toEqual([
        'recipe_lookup',
        'inventory_search',
      ]);
      const second = posted(t.fetch, 1).messages as unknown as {
        role: string;
        tool_call_id?: string;
        tool_calls?: { id: string }[];
      }[];
      const assistantMessage = second.find(
        (message) => message.role === 'assistant' && message.tool_calls,
      );
      expect(assistantMessage?.tool_calls?.map((call) => call.id)).toEqual([
        'c1',
        'c2',
      ]);
      expect(
        second
          .filter((message) => message.role === 'tool')
          .map((message) => message.tool_call_id),
      ).toEqual(['c1', 'c2']);
    });

    it('flags a cut tool result while keeping the full card', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(jsonReply(toolReply('inventory_search', {})));
      const longName = 'م'.repeat(200);
      t.inventoryService.listItems.mockResolvedValue({
        items: Array.from(
          { length: INVENTORY_SEARCH_ROW_LIMIT },
          (_, index) => ({
            _id: randomUUID(),
            name: `${longName} ${index}`,
            currentStock: 10,
            minStock: 1,
            baseUnit: 'g',
          }),
        ),
        total: INVENTORY_SEARCH_ROW_LIMIT,
      });

      const reply = await t.service.message(ownerId, {
        prompt: 'انبار',
      } as never);

      // Only the copy in the next prompt was cut; the stored card is complete.
      expect(reply.truncated).toBe(true);
      expect(reply.report?.rows).toHaveLength(INVENTORY_SEARCH_ROW_LIMIT);
      // A cut tool result is not the step cap, so it must not claim one.
      expect(reply.text).not.toContain(ASSISTANT_LOOP_TRUNCATED_NOTE);
    });

    it('keeps the card when the final model message is empty after a tool', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch
        .mockResolvedValueOnce(
          jsonReply(toolReply('sales_report', { days: 7 })),
        )
        .mockResolvedValueOnce(
          jsonReply({
            choices: [{ message: { role: 'assistant', content: '   ' } }],
          }),
        );

      const reply = await t.service.message(ownerId, {
        prompt: 'فروش',
      } as never);

      // Nothing to say is not a failure once a card exists: the card is the
      // answer, and its title is the text.
      expect(reply.report).toBeDefined();
      expect(reply.text).toBe(reply.report?.title);
      expect(reply.evidence).toHaveLength(1);
    });

    it('stops the loop when the answer time budget is spent', async () => {
      const t = setup();
      restoreAll = t.restore;
      let clock = 0;
      const now = jest.spyOn(Date, 'now').mockImplementation(() => clock);
      t.fetch.mockImplementation(() => {
        // The first upstream call uses up the whole 30s budget.
        clock = 30_000;
        return Promise.resolve(
          jsonReply(toolReply('sales_report', { days: 7 })),
        );
      });
      try {
        const reply = await t.service.message(ownerId, {
          prompt: 'فروش',
        } as never);

        // No second call is started against an already-spent budget.
        expect(t.fetch).toHaveBeenCalledTimes(1);
        expect(reply.truncated).toBe(true);
        expect(reply.text).toContain(ASSISTANT_LOOP_TIMEOUT_NOTE);
        expect(reply.evidence).toHaveLength(1);
      } finally {
        now.mockRestore();
      }
    });

    it('replaces a number no tool reported and marks the grounding partial', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch
        .mockResolvedValueOnce(
          jsonReply(toolReply('sales_report', { days: 7 })),
        )
        .mockResolvedValueOnce(jsonReply(proseReply('فروش ۹۹۹ تومان بود.')));

      const reply = await t.service.message(ownerId, {
        prompt: 'فروش',
      } as never);

      expect(reply.grounding?.numericCheck).toBe('failed');
      expect(reply.grounding?.status).toBe('partial');
      // The invented number is gone from the answer, in either digit script.
      expect(reply.text).not.toContain('۹۹۹');
      expect(reply.text).not.toContain('999');
      // What is left is the card itself, which is tool output.
      expect(reply.text).toContain(reply.report?.title ?? '');
      expect(reply.text).toContain(reply.report?.metrics[0]?.value ?? '');
    });

    it('keeps the earlier evidence when a later tool is refused by the plan', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch
        .mockResolvedValueOnce(
          jsonReply(toolReply('sales_report', { days: 7 })),
        )
        .mockResolvedValueOnce(jsonReply(toolReply('stock_audit', {})));
      t.reportsService.getOverview
        .mockResolvedValueOnce(reportsOverview())
        .mockRejectedValueOnce(new PlanLimitExceededException('plus'));

      const reply = await t.service.message(ownerId, {
        prompt: 'فروش و انبار',
      } as never);

      expect(reply.text).toBe(t.i18n.t('assistant.tool_not_available_on_plan'));
      expect(reply.report).toBeUndefined();
      expect(reply.action).toBeUndefined();
      // The sales read did happen and stays cited; the refused tool added none.
      expect(reply.evidence).toHaveLength(1);
      expect(reply.evidence?.[0]?.tool).toBe('sales_report');
    });

    it('refuses to propose a category inside a menu the owner does not hold', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(toolReply('category_create', { menuId, name: 'نوشیدنی' })),
      );
      t.menuService.getMenuById.mockRejectedValue(
        new NotFoundException('menu.menu_not_found'),
      );

      await expect(
        t.service.message(ownerId, { prompt: 'دسته بساز' } as never),
      ).rejects.toThrow('menu.menu_not_found');
      // The target was proven before any builder ran, so nothing was written.
      expect(t.menuService.createCategory).not.toHaveBeenCalled();
      expect(t.menuService.createMenu).not.toHaveBeenCalled();
    });

    it('refuses to propose a stock change on an item the owner does not hold', async () => {
      const t = setup();
      restoreAll = t.restore;
      t.fetch.mockResolvedValue(
        jsonReply(
          toolReply('stock_in', {
            itemId: inventoryItemId,
            qty: 2,
            unit: 'kg',
            unitPrice: 1000,
          }),
        ),
      );
      t.inventoryService.getItemDetail.mockRejectedValue(
        new NotFoundException('inventory.item_not_found'),
      );

      await expect(
        t.service.message(ownerId, { prompt: 'دو کیلو خریدم' } as never),
      ).rejects.toThrow('assistant.inventory_item_not_found');
      expect(t.inventoryService.stockIn).not.toHaveBeenCalled();
    });
  });
});

describe('AssistantService سند §۸ acceptance', () => {
  it('resumes the interrupted stock_adjust from the clarification pick, without a model round-trip', async () => {
    const t = setup();
    restoreAll = t.restore;
    t.fetch.mockResolvedValue(
      jsonReply(
        toolReply('stock_adjust', {
          itemName: 'چای',
          delta: -2,
          unit: 'kg',
        }),
      ),
    );
    t.inventoryService.listItems.mockResolvedValue({
      items: [
        { _id: itemA, name: 'چای' },
        { _id: itemB, name: 'چای' },
      ],
      total: 2,
    });

    const first = await t.service.message(ownerId, {
      prompt: 'چای',
    } as never);
    const clarificationId = first.clarification?.id as string;
    expect(clarificationId).toBeDefined();
    // The second turn was stored with its resume payload (§۵ persistence).
    const turns = t.conversationService.appendTurn.mock.calls.map(
      (call) => (call as unknown[])[2] as Record<string, unknown>,
    );
    expect(turns[1].clarification).toBeDefined();
    expect(turns[1].pendingIntent).toEqual(
      expect.objectContaining({ tool: 'stock_adjust', arg: 'itemId' }),
    );

    t.conversationService.findClarification.mockResolvedValue({
      clarification: turns[1].clarification as Record<string, unknown>,
      pendingIntent: turns[1].pendingIntent as Record<string, unknown>,
    });
    const resumed = await t.service.message(ownerId, {
      prompt: 'چای',
      conversationId,
      clarification: { id: clarificationId, optionId: itemB },
    } as never);

    expect(resumed.action?.tool).toBe('stock_adjust');
    expect(resumed.action?.args.itemId).toBe(itemB);
    expect(resumed.action?.args.itemName).toBeUndefined();
    // Resume is deterministic: the model was not asked again.
    expect(t.fetch).toHaveBeenCalledTimes(1);
  });

  it('refuses an expired clarification pick instead of guessing', async () => {
    const t = setup();
    restoreAll = t.restore;
    t.conversationService.findClarification.mockResolvedValue({
      clarification: {
        id: proposalActionId,
        question: 'کدام؟',
        options: [{ id: itemA, label: 'چای' }],
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      },
      pendingIntent: { tool: 'stock_adjust', args: {}, arg: 'itemId' },
    });

    await expect(
      t.service.message(ownerId, {
        prompt: 'چای',
        conversationId,
        clarification: { id: proposalActionId, optionId: itemA },
      } as never),
    ).rejects.toThrow('assistant.clarification_expired');
  });

  it('never executes a tool the prompt grouping did not offer', async () => {
    const t = setup();
    restoreAll = t.restore;
    t.fetch
      .mockResolvedValueOnce(
        jsonReply(
          toolReply('price_update', {
            itemIds: [itemA],
            percent: 10,
            direction: 'increase',
          }),
        ),
      )
      .mockResolvedValue(jsonReply(proseReply('گزارش فروش آماده است.')));

    const result = await t.service.message(ownerId, {
      prompt: 'گزارش فروش این هفته را بده',
    } as never);

    expect(result.action).toBeUndefined();
    expect(t.menuService.repriceItems).not.toHaveBeenCalled();
    expect(t.itemRepository.findOwnedItemById).not.toHaveBeenCalled();
  });

  it('stops a disabled tool both in the loop and at execute (سند §۷ kill-switch)', async () => {
    const t = setup({
      ...ENV,
      ASSISTANT_DISABLED_TOOLS: 'price_update',
    });
    restoreAll = t.restore;
    t.fetch
      .mockResolvedValueOnce(
        jsonReply(
          toolReply('price_update', {
            itemIds: [itemA],
            percent: 10,
            direction: 'increase',
          }),
        ),
      )
      .mockResolvedValue(jsonReply(proseReply('این بخش موقتاً غیرفعال است.')));

    const result = await t.service.message(ownerId, {
      prompt: 'قیمت برگر را بالا ببر',
    } as never);
    expect(result.action).toBeUndefined();
    expect(t.menuService.repriceItems).not.toHaveBeenCalled();

    await expect(
      t.service.execute(ownerId, {
        tool: 'price_update',
        args: { itemIds: [itemA], percent: 10, direction: 'increase' },
        confirmation: true,
        conversationId,
        actionId: proposalActionId,
      } as never),
    ).rejects.toThrow('assistant.tool_disabled');
    expect(t.planLimits.consumeAiQuota).toHaveBeenCalledTimes(1);
  });

  it('redacts contact data from what the model reads in a tool result (سند §۷)', async () => {
    const t = setup();
    restoreAll = t.restore;
    t.fetch
      .mockResolvedValueOnce(jsonReply(toolReply('debt_report', {})))
      .mockResolvedValue(jsonReply(proseReply('یک بدهی باز وجود دارد.')));

    await t.service.message(ownerId, {
      prompt: 'بدهی‌های باز را بگو',
    } as never);

    const secondBody = JSON.parse(
      (t.fetch.mock.calls[1] as [string, RequestInit])[1].body as string,
    ) as { messages: { role: string; content: string }[] };
    const toolMessages = secondBody.messages
      .filter((m) => m.role === 'tool')
      .map((m) => m.content)
      .join('\n');
    expect(toolMessages).not.toContain('09120000000');
    expect(toolMessages).not.toContain('customerPhone');
  });

  it('refuses a stale debt settlement whose balance moved since the preview (§۶.۲)', async () => {
    const t = setup();
    restoreAll = t.restore;
    t.orderService.getDebtDetail.mockResolvedValue({
      debt: { orderId: orderIdVal, total: 9000, paid: 0, balance: 9000 },
      order: {
        orderNumber: '101',
        customerName: 'علی',
        total: 9000,
        status: 'served',
      },
    });

    await expect(
      executeConfirmed(t, {
        tool: 'debt_settle',
        args: { orderId: orderIdVal, amount: 5000, expectedBalance: 8000 },
        confirmation: true,
        conversationId,
      }),
    ).rejects.toThrow('assistant.proposal_stale');
    expect(t.orderService.settleDebt).not.toHaveBeenCalled();
  });

  it('executes a confirmed debt settlement once and audits it', async () => {
    const t = setup();
    restoreAll = t.restore;

    const result = await executeConfirmed(t, {
      tool: 'debt_settle',
      args: { orderId: orderIdVal, amount: 5000, expectedBalance: 8000 },
      confirmation: true,
      conversationId,
    });

    expect(result.ok).toBe(true);
    expect(t.orderService.settleDebt).toHaveBeenCalledWith(
      ownerId,
      orderIdVal,
      5000,
    );
    expect(t.auditService.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'assistant.debt_settle',
        targetType: 'order',
        targetId: orderIdVal,
      }),
    );
  });

  it('refuses a stale shift close whose expected cash moved since the preview (§۶.۲)', async () => {
    const t = setup();
    restoreAll = t.restore;
    t.shiftService.getOpenOwnerShift.mockResolvedValue({
      shift: { _id: shiftIdVal, expectedCash: 120000, status: 'open' },
    });

    await expect(
      executeConfirmed(t, {
        tool: 'shift_end',
        args: { closingCash: 90000, expectedCash: 100000 },
        confirmation: true,
        conversationId,
      }),
    ).rejects.toThrow('assistant.proposal_stale');
    expect(t.shiftService.clockOut).not.toHaveBeenCalled();
  });

  it('executes a confirmed item_update through the menu service and re-proves it', async () => {
    const t = setup();
    restoreAll = t.restore;
    t.itemRepository.findOwnedItemById.mockResolvedValue(
      menuItem(itemA, 'برگر', 120000),
    );

    const result = await executeConfirmed(t, {
      tool: 'item_update',
      args: { itemId: itemA, price: 120000 },
      confirmation: true,
      conversationId,
    });

    expect(result.ok).toBe(true);
    expect(t.menuService.updateItem).toHaveBeenCalledWith(
      ownerId,
      expect.objectContaining({ itemId: itemA, price: 120000 }),
    );
    expect(result.result?.after).toEqual({ itemId: itemA });
  });

  it('answers app_help from the catalog when no guide chunk confirms more, and abstains honestly otherwise', async () => {
    const t = setup();
    restoreAll = t.restore;
    t.fetch
      .mockResolvedValueOnce(
        jsonReply(
          toolReply('app_help', { question: 'رسپی را از کجا تعریف کنم؟' }),
        ),
      )
      .mockResolvedValue(jsonReply(proseReply('مسیر رسپی در وب است.')));

    const helped = await t.service.message(ownerId, {
      prompt: 'رسپی را از کجا تعریف کنم؟',
    } as never);
    expect(helped.report?.title).toBe('راهنمای آوید');
    expect(helped.report?.metrics[0].value).toContain('/dashboard/recipes');
    // A guide card is not a business window: it never claims "today".
    expect(helped.report?.period).toBeUndefined();

    t.fetch
      .mockReset()
      .mockResolvedValueOnce(
        jsonReply(toolReply('app_help', { question: 'xyzzyplugh' })),
      )
      .mockResolvedValue(jsonReply(proseReply('پیدا نکردم.')));
    const abstained = await t.service.message(ownerId, {
      prompt: 'xyzzyplugh چطور است؟',
    } as never);
    // No relevant guide is a suppression, not a «تأیید نشد» card: nothing was
    // read, so nothing may be cited and the answer cannot be verified.
    expect(abstained.report).toBeUndefined();
    expect(abstained.evidence).toBeUndefined();
    expect(abstained.grounding).toBeUndefined();
    expect(abstained.text).toBe('پیدا نکردم.');
  });

  it('guides a general employees question to /dashboard/employees, never to POS', async () => {
    const t = setup();
    restoreAll = t.restore;
    t.fetch
      .mockResolvedValueOnce(
        jsonReply(
          toolReply('app_help', {
            question: 'مدیریت کارکنان به چه صورت است در این سیستم؟',
          }),
        ),
      )
      .mockResolvedValue(jsonReply(proseReply('از بخش کارکنان انجام می‌شود.')));

    const result = await t.service.message(ownerId, {
      prompt: 'مدیریت کارکنان به چه صورت است در این سیستم؟',
    } as never);

    expect(result.report?.title).toBe('راهنمای آوید');
    expect(result.report?.period).toBeUndefined();
    expect(result.report?.metrics[0].value).toContain('/dashboard/employees');
    expect(result.report?.metrics[0].value).not.toContain('/dashboard/pos');
  });

  it('still guides an explicit in-person order question to /dashboard/pos', async () => {
    const t = setup();
    restoreAll = t.restore;
    t.fetch
      .mockResolvedValueOnce(
        jsonReply(
          toolReply('app_help', {
            question: 'سفارش حضوری را از کجا ثبت کنم؟',
          }),
        ),
      )
      .mockResolvedValue(jsonReply(proseReply('از صندوق فروش ثبت کنید.')));

    const result = await t.service.message(ownerId, {
      prompt: 'سفارش حضوری را از کجا ثبت کنم؟',
    } as never);

    expect(result.report?.title).toBe('راهنمای آوید');
    expect(result.report?.period).toBeUndefined();
    expect(result.report?.metrics[0].value).toContain('/dashboard/pos');
  });

  it('suppresses a tied app_help lookup (صندوق): no report, no evidence, no grounding, clarifying text', async () => {
    const t = setup();
    restoreAll = t.restore;
    t.fetch
      .mockResolvedValueOnce(
        jsonReply(toolReply('app_help', { question: 'صندوق' })),
      )
      .mockResolvedValue(jsonReply(proseReply('')));

    const result = await t.service.message(ownerId, {
      prompt: 'صندوق چطور است؟',
    } as never);

    expect(result.report).toBeUndefined();
    expect(
      (result.evidence ?? []).filter((entry) => entry.tool === 'app_help'),
    ).toEqual([]);
    expect(result.evidence).toBeUndefined();
    expect(result.grounding).toBeUndefined();
    expect(result.text).toBe(
      'برای این موضوع راهنمای مشخصی در راهنمای آوید پیدا نکردم. منظورتان کدام بخش است؟',
    );
    const second = posted(t.fetch, 1);
    const toolMessage = second.messages.find((m) => m.role === 'tool');
    expect(toolMessage).toBeDefined();
    expect((JSON.parse(toolMessage!.content) as { error: string }).error).toBe(
      'no_relevant_guide',
    );
    // Reload-safety: the persisted assistant turn carries no card, no
    // evidence and no grounding — a reloaded thread cannot resurrect them.
    const turns = t.conversationService.appendTurn.mock.calls.map(
      (call) => (call as unknown[])[2] as Record<string, unknown>,
    );
    const persisted = turns[turns.length - 1];
    expect(persisted.role).toBe('assistant');
    expect(persisted.text).toBe(
      'برای این موضوع راهنمای مشخصی در راهنمای آوید پیدا نکردم. منظورتان کدام بخش است؟',
    );
    expect(persisted.report).toBeUndefined();
    expect(persisted).not.toHaveProperty('evidence');
    expect(persisted).not.toHaveProperty('grounding');
  });

  it('suppresses a tied capability_lookup (صندوق) the same way', async () => {
    const t = setup();
    restoreAll = t.restore;
    t.fetch
      .mockResolvedValueOnce(
        jsonReply(toolReply('capability_lookup', { topic: 'صندوق' })),
      )
      .mockResolvedValue(jsonReply(proseReply('')));

    const result = await t.service.message(ownerId, {
      prompt: 'آیا آوید صندوق دارد؟',
    } as never);

    expect(result.report).toBeUndefined();
    expect(
      (result.evidence ?? []).filter(
        (entry) => entry.tool === 'capability_lookup',
      ),
    ).toEqual([]);
    expect(result.evidence).toBeUndefined();
    expect(result.grounding).toBeUndefined();
    expect(result.text).toBe(
      'برای این موضوع راهنمای مشخصی در راهنمای آوید پیدا نکردم. منظورتان کدام بخش است؟',
    );
    const second = posted(t.fetch, 1);
    const toolMessage = second.messages.find((m) => m.role === 'tool');
    expect((JSON.parse(toolMessage!.content) as { error: string }).error).toBe(
      'no_relevant_guide',
    );
  });

  it('keeps model prose when a suppressed guide is the only tool and the model answers anyway', async () => {
    const t = setup();
    restoreAll = t.restore;
    t.fetch
      .mockResolvedValueOnce(
        jsonReply(toolReply('capability_lookup', { topic: 'صندوق' })),
      )
      .mockResolvedValue(
        jsonReply(proseReply('منظورتان صندوق فروش است یا صندوق و شیفت؟')),
      );

    const result = await t.service.message(ownerId, {
      prompt: 'صندوق؟',
    } as never);

    expect(result.report).toBeUndefined();
    expect(result.evidence).toBeUndefined();
    expect(result.grounding).toBeUndefined();
    expect(result.text).toBe('منظورتان صندوق فروش است یا صندوق و شیفت؟');
  });

  it('allows a document-only app_help guide (tied catalog, real hits) with no path metric and no period', async () => {
    const t = setup();
    restoreAll = t.restore;
    t.knowledgeService.retrieve = jest.fn().mockResolvedValue([
      {
        chunkId: 'chunk-9',
        sourcePath: 'docs/10-assistant/README.md',
        heading: 'صندوق',
        content: 'راهنمای صندوق در سند.',
        score: 1,
      },
    ]) as never;
    t.fetch
      .mockResolvedValueOnce(
        jsonReply(toolReply('app_help', { question: 'صندوق' })),
      )
      .mockResolvedValue(jsonReply(proseReply('در راهنما ببینید.')));

    const result = await t.service.message(ownerId, {
      prompt: 'صندوق چطور است؟',
    } as never);

    expect(result.report?.title).toBe('راهنمای آوید');
    expect(result.report?.period).toBeUndefined();
    // No accepted capability => no catalog path claim anywhere on the card.
    expect(
      (result.report?.metrics ?? []).map((metric) => metric.value).join(' '),
    ).not.toContain('/dashboard/');
    expect(
      (result.report?.rows ?? []).map((row) => row.label).join(' '),
    ).toContain('docs/10-assistant/README.md');
    const documentEvidence = (result.evidence ?? []).filter(
      (entry) => entry.kind === 'document',
    );
    expect(documentEvidence).toHaveLength(1);
    expect(documentEvidence[0].chunkId).toBe('chunk-9');
  });

  it('suppresses a weak document-only hit whose heading shares no distinctive token with the question', async () => {
    const t = setup();
    restoreAll = t.restore;
    // A body-only mention (or any positive score) is not a strong hit: the
    // heading «گزارش فروش روزانه» shares no distinctive token with «صندوق»,
    // so the tied catalog stays unresolved and nothing may be cited.
    t.knowledgeService.retrieve = jest.fn().mockResolvedValue([
      {
        chunkId: 'chunk-weak',
        sourcePath: 'docs/reports.md',
        heading: 'گزارش فروش روزانه',
        content: 'در متن این سند از صندوق نام برده شده است.',
        score: 1,
      },
    ]) as never;
    t.fetch
      .mockResolvedValueOnce(
        jsonReply(toolReply('app_help', { question: 'صندوق' })),
      )
      .mockResolvedValue(jsonReply(proseReply('')));

    const result = await t.service.message(ownerId, {
      prompt: 'صندوق چطور است؟',
    } as never);

    expect(result.report).toBeUndefined();
    expect(result.evidence).toBeUndefined();
    expect(result.grounding).toBeUndefined();
    expect(result.text).toBe(
      'برای این موضوع راهنمای مشخصی در راهنمای آوید پیدا نکردم. منظورتان کدام بخش است؟',
    );
    const second = posted(t.fetch, 1);
    const toolMessage = second.messages.find((m) => m.role === 'tool');
    expect((JSON.parse(toolMessage!.content) as { error: string }).error).toBe(
      'no_relevant_guide',
    );
  });

  it('keeps onWeb/onMobile and the plan footer for an accepted capability, without a period', async () => {
    const t = setup();
    restoreAll = t.restore;
    t.fetch
      .mockResolvedValueOnce(
        jsonReply(toolReply('capability_lookup', { topic: 'recipe' })),
      )
      .mockResolvedValue(jsonReply(proseReply('در وب هست.')));

    const result = await t.service.message(ownerId, {
      prompt: 'آیا آوید رسپی دارد؟',
    } as never);

    expect(result.report?.period).toBeUndefined();
    expect(result.report?.metrics[0]).toEqual(
      expect.objectContaining({ label: 'در وب', value: '/dashboard/recipes' }),
    );
    expect(result.report?.metrics[1]).toEqual(
      expect.objectContaining({ label: 'در موبایل', value: 'وجود ندارد' }),
    );
    expect(result.report?.footer).toContain('وضعیت اشتراک');
  });

  it('grounds app_help answers in document evidence with citations', async () => {
    const t = setup();
    restoreAll = t.restore;
    t.knowledgeService.retrieve = jest.fn().mockResolvedValue([
      {
        chunkId: 'chunk-1',
        sourcePath: 'docs/03-backend/menu-and-content.md',
        heading: 'رسپی',
        content: 'از بخش رسپی تعریف کنید.',
        score: 1,
      },
    ]) as never;
    t.fetch
      .mockResolvedValueOnce(
        jsonReply(
          toolReply('app_help', { question: 'رسپی را از کجا تعریف کنم؟' }),
        ),
      )
      .mockResolvedValue(jsonReply(proseReply('در بخش رسپی تعریف کنید.')));

    const result = await t.service.message(ownerId, {
      prompt: 'رسپی را از کجا تعریف کنم؟',
    } as never);

    const documentEvidence = (result.evidence ?? []).filter(
      (entry) => entry.kind === 'document',
    );
    expect(documentEvidence).toHaveLength(1);
    expect(documentEvidence[0].sourcePath).toBe(
      'docs/03-backend/menu-and-content.md',
    );
    expect(documentEvidence[0].chunkId).toBe('chunk-1');
  });
});
