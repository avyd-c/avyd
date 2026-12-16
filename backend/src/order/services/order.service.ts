import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CACHE_MANAGER, Cache } from '@nestjs/cache-manager';
import { ConfigService } from '@nestjs/config';
import { randomBytes, timingSafeEqual } from 'crypto';
import { MenuRepository } from '../../menu/services/menu.repository';
import { ItemRepository } from '../../menu/services/item.repository';
import { RecipeService } from '../../inventory/services/recipe.service';
import { InventoryService } from '../../inventory/services/inventory.service';
import { UserService } from '../../user/services/user.service';
import { MessagingService } from '../../messaging/messaging.service';
import { PushService } from '../../push/services/push.service';
import { PlanLimitsService } from '../../subscription/services/plan-limits.service';
import { ShiftService } from '../../employee/services/shift.service';
import { CreatePublicOrderDto } from '../dto/create-public-order.dto';
import { CreateManualOrderDto } from '../dto/create-manual-order.dto';
import { FeedOrdersDto } from '../dto/feed-orders.dto';
import { ListOrdersDto } from '../dto/list-orders.dto';
import { ListDebtDto } from '../dto/list-debt.dto';
import { ListAdminOrdersDto } from '../dto/list-admin-orders.dto';
import { TrendOrdersDto } from '../dto/trend-orders.dto';
import { RefundOrderDto } from '../dto/refund-order.dto';
import { RegisterTenderDto } from '../dto/register-tender.dto';
import { InitiateOrderPaymentDto } from '../dto/initiate-order-payment.dto';
import { VerifyOrderPaymentDto } from '../dto/verify-order-payment.dto';
import {
  allowedNext,
  isOrderPaymentMethodAllowed,
  isValidTransition,
  ORDER_PAYMENT_METHODS,
  resolveOrderTypes,
} from '../order-status';
import type {
  OrderPaymentMethod,
  OrderSource,
  OrderStatus,
  OrderType,
} from '../order-status';
import { OrderRepository } from './order.repository';
import type {
  CustomerDebtRow,
  OrderFeedRow,
  OrderPaymentIntentRow,
  OrderRefundRow,
  OrderRow,
  OrderTenderRow,
} from './order.repository';
import { orderIdempotencyFingerprint } from '../order-idempotency';
import { CustomerService } from '../../customer/services/customer.service';
import { LoyaltyService } from '../../customer/services/loyalty.service';
import { AuditService } from '../../audit/services/audit.service';
import { TableService } from '../../table/services/table.service';
import { ZarinpalService } from '../../subscription/services/zarinpal.service';
import type { ZarinpalVerifyResult } from '../../subscription/services/zarinpal.service';
import {
  isUniqueViolation,
  uniqueViolationTargets,
} from '../../common/prisma/prisma-errors';
import { toUuidOrNull } from '../../common/utils/uuid';
import { PrismaService } from '../../prisma/prisma.service';
import type { Prisma } from '../../generated/prisma/client';

/**
 * How long the live-feed summary is reused before it is recomputed (#251).
 *
 * Short on purpose: a new order invalidates the key explicitly, so this TTL
 * only bounds staleness if an invalidation is ever missed. 10s is under half
 * the client poll interval.
 */
const ORDER_SUMMARY_TTL_MS = 10_000;

/**
 * Zarinpal's public test merchant, the value `ZarinpalService` falls back to
 * when `ZARINPAL_MERCHANT_ID` is unset. A payment "configured" with it targets
 * the sandbox, so it counts as a placeholder, never as a real merchant (#311).
 */
const ZARINPAL_TEST_MERCHANT_ID = '00000000-0000-0000-0000-000000000000';

interface OrderLineInput {
  menuItemId: string;
  qty: number;
  selections?: { groupName: string; optionName: string }[];
}

export interface OrderSelectedOptionResponse {
  groupName: string;
  optionName: string;
  priceDelta: number;
}

/**
 * One ledger row as the owner sees it after a settlement (#152).
 * `balance = total - paid`; a zero balance means fully settled.
 */
export interface CustomerDebtView {
  orderId: string;
  customerPhone: string;
  total: number;
  paid: number;
  balance: number;
}

/**
 * One refund as the wire sees it (#198).
 *
 * `paid` is the base the refund was capped against (a credit order's
 * collected debt, otherwise the order total). `refundedTotal` is the ledger
 * row's snapshot: the order's total right after that refund, echoed verbatim
 * on a replay. `refundable`/`fullyRefunded` describe the order NOW, from its
 * current refunded total, so a replay after later refunds is not stale.
 */
export interface OrderRefundResponse {
  refundId: string;
  orderId: string;
  orderNumber: string;
  amount: number;
  /** Trimmed request reason; `''` when none was given. */
  reason: string;
  refundedTotal: number;
  paid: number;
  refundable: number;
  fullyRefunded: boolean;
  stockReversed: boolean;
  createdAt: unknown;
}

/** Caller identity the controller forwards for one refund (#198). */
export interface RefundActor {
  /** Employee id when an employee asked; the tenant owner otherwise. */
  employeeId?: string;
  /** Token role stored on the ledger row (`user|admin|employee`). */
  actorRole?: string;
  /** Fastify request id, copied onto the audit row. */
  requestId?: string;
}

/** Caller identity the controller forwards for one tender (#310). */
export interface TenderActor {
  /** Employee id when an employee asked; the tenant owner otherwise. */
  employeeId?: string;
  /** Token role stored on the ledger row (`user|admin|employee`). */
  actorRole?: string;
  /** Fastify request id, copied onto the audit row. */
  requestId?: string;
}

/** One tender as the receipt breakdown renders it (#310). */
export interface OrderTenderSummary {
  id: string;
  method: string;
  amount: number;
  /** ISO 8601, server clock. */
  paidAt: string;
  /** Present only when one was stored. */
  gatewayRef?: string;
}

/** The register-tender answer: the ledger row plus the order's payment state. */
export interface OrderTenderResponse {
  tender: OrderTenderSummary & { orderId: string };
  orderNumber: string;
  total: number;
  paidAmount: number;
  remaining: number;
  isPaid: boolean;
  /** OrderStatus after this call (`completed` when this call completed it). */
  status: string;
}

/**
 * The initiate-online-payment answer (#311): where to send the customer and
 * for how much. `amount` is server-derived (the remaining balance), in the
 * app's money unit; the client never proposes it.
 */
export interface OrderPaymentInitiateResponse {
  intentId: string;
  orderId: string;
  orderNumber: string;
  authority: string;
  /** Gateway redirect URL the customer's browser is sent to. */
  paymentUrl: string;
  amount: number;
}

/**
 * One handled callback outcome (#311). Both outcomes are 200: the order and
 * the payment state ride along so the result page renders without a second
 * read, and `redirectUrl` is the page the customer's browser lands on.
 */
export interface OrderPaymentVerifyResponse {
  status: 'paid' | 'failed';
  orderId: string;
  orderNumber: string;
  /** The amount this online payment was for, in the app's money unit. */
  amount: number;
  /** Sum of the order's tenders now (gross, like the tender route). */
  paidAmount: number;
  remaining: number;
  isPaid: boolean;
  orderStatus: string;
  /** Paid only: the tender this callback wrote (or already had). */
  tenderId?: string;
  /** The gateway reference, when the gateway gave one. */
  refId?: string;
  redirectUrl: string;
}

export interface OrderItemResponse {
  menuItemId: string;
  nameSnapshot: string;
  unitPriceSnapshot: number;
  qty: number;
  lineTotal: number;
  selectedOptions: OrderSelectedOptionResponse[];
}

/**
 * Constant-time comparison for the public cancel/track token, mirroring
 * `fingerprintsEqual` in `auth/services/token.service.ts`.
 *
 * `!==` short-circuits on the first differing byte, so it leaks how many leading
 * characters of a guessed token matched — enough to narrow a 64-char hex token
 * one character at a time instead of guessing it outright. The length guard runs
 * first because `timingSafeEqual` throws on unequal buffer lengths.
 */
function cancelTokensMatch(actual: string, presented: string): boolean {
  const aBuf = Buffer.from(actual, 'utf8');
  const bBuf = Buffer.from(presented, 'utf8');
  return aBuf.length === bBuf.length && timingSafeEqual(aBuf, bBuf);
}

/**
 * Internal marker for a lost pending-expiry race (#215): another runner moved
 * the order between the read and the compare-and-set. The throw rolls the stock
 * credit back with the transaction, and `expirePendingOrder` catches it and
 * answers "nothing expired" — it never reaches the wire.
 */
class PendingExpiryRace extends Error {
  constructor() {
    super('pending order expiry lost the status race');
  }
}

export interface OrderHistoryResponse {
  from: string;
  to: string;
  at: unknown;
  by: string;
  note: string;
}

export interface OrderResponse {
  id: string;
  userId: string;
  menuId: string;
  orderNumber: string;
  type: string;
  table: string;
  customerName: string;
  customerPhone: string;
  lang: string;
  items: OrderItemResponse[];
  subtotal: number;
  discount: number;
  /** #309: frozen receipt breakdown, integer Rial. Always present; 0 on legacy rows. */
  serviceCharge: number;
  tax: number;
  tip: number;
  /** #197: echoed only when a promo code was applied to this order. */
  discountCode?: string;
  total: number;
  status: string;
  statusHistory: OrderHistoryResponse[];
  notes: string;
  source: string;
  cancelReason: string;
  /** Optional prep estimate in minutes (#122); absent means unknown. */
  etaMinutes?: number;
  /** Cashier wire (#143): absent on legacy orders means "unknown". */
  paymentMethod?: string;
  employeeId?: string;
  cashRegisterId?: string;
  /** #194: the CRM customer the order was linked to, when there is one. */
  customerId?: string;
  /** #198: refund ledger view, present on the single-order detail only. */
  refunded?: number;
  refundable?: number;
  fullyRefunded?: boolean;
  /** #310: tender ledger view, present on the single-order detail only. */
  paidAmount?: number;
  remaining?: number;
  isPaid?: boolean;
  tenders?: OrderTenderSummary[];
  createdAt?: unknown;
  updatedAt?: unknown;
  [key: string]: unknown;
}

export interface OrderCreateResponse extends OrderResponse {
  cancelToken: string;
}

export interface OrderSummaryResponse {
  byStatus: Record<string, number>;
  today: number;
  active: number;
  revenue: {
    total: number;
    today: number;
    active: number;
  };
  topItems: Array<{ name: string; qty: number; revenue: number }>;
}

/**
 * One bucket of the owner's sales trend: a single owner-local calendar day.
 *
 * Every day of the requested window is present, including the quiet ones. A
 * missing bucket would force the dashboard to interpolate a gap it has no
 * honest value for.
 */
export interface OrderTrendPoint {
  /** `YYYY-MM-DD` in the owner's own timezone, never a UTC-shifted slice. */
  date: string;
  orders: number;
  /** Plain sum of `Order.total` for the day — the unit `Item.price` uses. */
  revenue: number;
}

/**
 * The window the owner asked for, and the equal-length window before it.
 *
 * `previous` exists so the dashboard can put a delta next to the series without
 * a second round trip: it is derived from the same repository read.
 */
export interface OrderTrendResponse {
  days: number;
  /** First bucket, inclusive. */
  from: string;
  /** Last bucket = today, owner-local. */
  to: string;
  /** Ascending by date, exactly `days` long, zero-filled. */
  points: OrderTrendPoint[];
  /** The sum over `points` — not a second query. */
  totals: { orders: number; revenue: number };
  /** The same length of days, ending the day before `from`. */
  previous: { orders: number; revenue: number };
}

/**
 * One row of the owner feed — the nine fields a board row renders, and nothing
 * else. The full order carries `items`, `customerPhone` and `cancelToken`; a
 * poll response is held in memory by every open tab, so it must not carry the
 * customer's tracking credential.
 */
export interface OrderFeedItemResponse {
  id: string;
  orderNumber: string;
  type: string;
  table: string;
  customerName: string;
  status: string;
  total: number;
  createdAt: string;
  updatedAt: string;
}

export interface OrderFeedResponse {
  /** Stamped before the read; echoed back as the next `since` cursor. */
  serverTime: string;
  hasChanges: boolean;
  updated: OrderFeedItemResponse[];
  hasMore: boolean;
  /**
   * Keyset continuation of this page: the raw `updatedAt` and `id` of the
   * last SERVED row, echoed verbatim by the client on the next request.
   * `null` once `hasMore` is false.
   */
  nextCursorUpdatedAt: string | null;
  nextCursorId: string | null;
  summary: OrderSummaryResponse;
}

interface FeasibleLine {
  /** Nullable on an order line whose catalogue item was deleted. */
  menuItemId: string | null;
  qty: number;
}

/**
 * #197: one promo code resolved against a priced subtotal, before its use is
 * reserved. `amount` is already clamped into `[0, subtotal]`.
 */
export interface AppliedOrderDiscount {
  id: string;
  code: string;
  maxUses: number | null;
  amount: number;
}

/** One recorded batch deduction, ready to be credited back. */
interface StockDebitInput {
  inventoryItemId: string;
  /** Null for an oversell deficit: it only deducted the item's `currentStock`. */
  batchId: string | null;
  qtyBase: number;
  unitCost: number;
  saleReferenceId: string;
}

/**
 * Flattens a `consumeSale` result into the exact deductions it made. Entries
 * with no `batchId` are oversell deficits: no batch was deducted for them, but
 * they must still be recorded so cancel restores `currentStock`.
 */
function debitsFromSale(
  sale: {
    referenceId?: string;
    lines?: {
      inventoryItemId: string;
      allocations?: {
        batchId: string | null;
        qtyBase: number;
        unitCost: number;
      }[];
    }[];
  } | null,
): StockDebitInput[] {
  const out: StockDebitInput[] = [];
  for (const line of sale?.lines ?? []) {
    for (const a of line.allocations ?? []) {
      if (!(a.qtyBase > 0)) continue;
      out.push({
        inventoryItemId: line.inventoryItemId,
        batchId: a.batchId,
        qtyBase: a.qtyBase,
        unitCost: a.unitCost,
        saleReferenceId: sale?.referenceId || 'unknown',
      });
    }
  }
  return out;
}

function idStr(id: unknown): string {
  if (typeof id === 'string') return id;
  if (typeof id === 'number' || typeof id === 'boolean') return String(id);
  return '';
}

function str(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return fallback;
}

function num(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * ISO 8601 for a stored timestamp, `''` for anything absent or unreadable.
 *
 * An empty string rather than `"Invalid Date"`: the feed row is rendered
 * directly, and a document written before `timestamps` existed must read as
 * "no timestamp" instead of putting a broken date in front of the owner.
 */
function iso(value: unknown): string {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString();
  }
  return '';
}

/**
 * Local midnight of the day `date` falls on — the exact boundary
 * `countByStatus` derives. Bucketing on UTC instead would file every
 * after-midnight order under the previous day for a restaurant east of UTC.
 */
function startOfLocalDay(date: Date): Date {
  const start = new Date(date.getTime());
  start.setHours(0, 0, 0, 0);
  return start;
}

/**
 * `YYYY-MM-DD` from the LOCAL getters. `toISOString()` is deliberately not
 * used anywhere near this: it slices in UTC and is off by a day either side of
 * midnight for most of this project's users.
 */
function localDayKey(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const year = date.getFullYear();
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  return `${year}-${month}-${day}`;
}

@Injectable()
export class OrderService {
  private readonly logger = new Logger(OrderService.name);

  /** Retry delays for SMS branch — exported so the spec can assert the schedule. */
  static readonly SMS_RETRY_DELAYS_MS = [1500, 4000] as const;

  constructor(
    private readonly orderRepo: OrderRepository,
    private readonly menuRepo: MenuRepository,
    private readonly itemRepo: ItemRepository,
    private readonly recipeService: RecipeService,
    private readonly inventoryService: InventoryService,
    private readonly userService: UserService,
    private readonly messaging: MessagingService,
    private readonly pushService: PushService,
    private readonly planLimits: PlanLimitsService,
    private readonly shiftService: ShiftService,
    private readonly prisma: PrismaService,
    // #194: resolves/creates the CRM customer for an order inside the order
    // transaction. `CustomerModule` is imported by `OrderModule`.
    private readonly customerService: CustomerService,
    // #201: the settlement audit trail shares the settlement transaction.
    // `AuditModule` is imported by `OrderModule`.
    private readonly auditService: AuditService,
    // #277: canonicalises a submitted table against the tenant's dining-room
    // map. `TableModule` is imported by `OrderModule`.
    private readonly tableService: TableService,
    // #311: the gateway guard reads DEPLOY_PROFILE/ZARINPAL_* and the callback
    // base reads FRONTEND_URL/CORS_ORIGIN. ConfigModule is global.
    private readonly config: ConfigService,
    // #311: the existing Zarinpal client. `SubscriptionModule` exports it; no
    // second provider and no second HTTP client is introduced.
    private readonly zarinpal: ZarinpalService,
    // #322: credits the customer's loyalty points once per completed order,
    // inside the completion transaction. `CustomerModule` exports it.
    private readonly loyaltyService: LoyaltyService,
    // Appended last. Clears the assistant context snapshot on creates and
    // status changes; CacheModule is global. Optional keeps older manual
    // constructions working; the helper no-ops without it.
    @Optional() @Inject(CACHE_MANAGER) private readonly cache?: Cache,
  ) {}

  /**
   * Clears this owner's assistant context snapshot (`assistant:ctx:{userId}`).
   *
   * Best-effort and fail-open: the order write above already succeeded, and
   * the next read rebuilds the snapshot from the live rows (TTL 600s), so a
   * cache outage must never fail the order write. Key format owned by
   * AssistantContextService.
   */
  /**
   * Clears every cached projection of this owner's orders: the assistant
   * context snapshot and the live-feed summary (#251).
   *
   * Called after every order write. Best-effort: a cache outage must never
   * fail the write, and the short summary TTL bounds staleness if a delete is
   * ever missed.
   */
  private async invalidateOrderCaches(userId: string): Promise<void> {
    if (!this.cache) return;
    await Promise.allSettled([
      this.cache.del(`assistant:ctx:${userId}`),
      this.cache.del(`order:summary:${userId}`),
    ]);
  }

  // ------------------------------------------------------------ public flows

  /**
   * The register an order is attributed to when the caller did not name one.
   *
   * An order belongs to the register that is on duty: an open shift is the
   * only row that says a register is actually being operated, so the earliest
   * open shift wins (owner self-open and employee shifts are treated alike).
   * With no shift open the oldest active register is the stable fallback, and
   * a business with no register at all keeps the legacy unlinked order —
   * public ordering must not fail because the owner has not created one yet.
   *
   * This is deliberately server-side: a QR customer cannot know which drawer
   * will take the money, and a client-sent id would be both unverifiable and
   * easy to forge.
   */
  private async resolveOrderRegister(
    ownerId: string,
  ): Promise<string | undefined> {
    const open = await this.prisma.shift.findFirst({
      where: { ownerId, status: 'open', cashRegisterId: { not: null } },
      orderBy: [{ clockInAt: 'asc' }, { id: 'asc' }],
      select: { cashRegisterId: true },
    });
    if (open?.cashRegisterId) return open.cashRegisterId;

    const register = await this.prisma.cashRegister.findFirst({
      where: { ownerId, isActive: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    return register?.id;
  }

  /**
   * Register ids an employee may read and operate. `[]` means unassigned, and
   * an empty scope must read as "no orders", never as "all orders".
   *
   * `tx` runs the assignment read inside the caller's transaction when one is
   * given, so a settlement can re-check the scope against the same snapshot it
   * writes in.
   */
  private async employeeRegisterIds(
    employeeId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<string[]> {
    const id = toUuidOrNull(employeeId);
    if (!id) return [];
    const db: Pick<Prisma.TransactionClient, 'employeeCashRegister'> =
      tx ?? this.prisma;
    const links = await db.employeeCashRegister.findMany({
      where: { employeeId: id },
      select: { cashRegisterId: true },
    });
    return links.map((link) => link.cashRegisterId);
  }

  /**
   * Employee order scope. Ownership is reported as absence, never `Forbidden`:
   * an order on another register reads as `order.order_not_found`.
   */
  private assertEmployeeRegisterAccess(
    order: { cashRegisterId?: string | null },
    cashRegisterIds: string[],
  ): void {
    if (
      !order.cashRegisterId ||
      !cashRegisterIds.includes(order.cashRegisterId)
    ) {
      throw new NotFoundException('order.order_not_found');
    }
  }

  /**
   * #197: resolves an order-level promo code against the priced subtotal.
   *
   * Codes are platform-wide (the schema has no tenant column), so `ownerId` is
   * accepted for symmetry with the rest of the order flow and is not filtered
   * on. Checks run in the contract's fixed order so one code always answers the
   * same reason: invalid/inactive, expired, used up, then scope.
   * `applicablePlans` is a subscription concept and is ignored here. The amount
   * is clamped into `[0, subtotal]`, so a promo can never make the total
   * negative nor add money to an order.
   */
  async resolveOrderDiscount(
    ownerId: string,
    code: string,
    subtotal: number,
  ): Promise<AppliedOrderDiscount> {
    const doc = await this.prisma.discountCode.findUnique({
      where: { code },
    });
    if (!doc || doc.isActive !== true) {
      throw new BadRequestException('order.discount_invalid');
    }
    if (doc.expiresAt && doc.expiresAt.getTime() < Date.now()) {
      throw new BadRequestException('order.discount_expired');
    }
    if (doc.maxUses !== null && doc.usedCount >= doc.maxUses) {
      throw new BadRequestException('order.discount_used_up');
    }
    if (doc.applicableToOrders !== true) {
      throw new BadRequestException('order.discount_not_applicable');
    }
    const raw =
      doc.type === 'percent'
        ? Math.round((subtotal * doc.value) / 100)
        : Math.round(doc.value);
    const amount = Math.min(Math.max(raw, 0), subtotal);
    return { id: doc.id, code: doc.code, maxUses: doc.maxUses, amount };
  }

  /**
   * The owner's order settings for gating (#205): which order types and
   * payment methods the business accepts. A failed read is `null`, and every
   * caller treats `null` as "nothing configured" — permissive. A settings
   * outage must never close a business that is still taking orders.
   */
  private async readOrderSettings(ownerId: string): Promise<{
    ordering_methods: string[];
    payment_methods: string[];
  } | null> {
    try {
      return await this.prisma.user.findUnique({
        where: { id: ownerId },
        select: { ordering_methods: true, payment_methods: true },
      });
    } catch (err) {
      // Fail-open is contractual, but a permanent failure must not read as
      // "nothing configured" without a signal.
      this.logger.warn(
        `Order settings unreadable for owner ${ownerId}: ${String(err)}`,
      );
      return null;
    }
  }

  /**
   * #309: the tenant's receipt rates in basis points (10000 = 100%).
   *
   * Read from the owner row at pricing time and never echoed on the order:
   * the frozen amounts are the receipt truth, so a later rate change cannot
   * rewrite history. Fail-open like `readOrderSettings` — an unreadable row
   * must not close a business that is still taking orders, and defaulting to
   * zero can only undercharge, never overcharge. A missing row (or a legacy
   * tenant) reads as zero, which is exactly the pre-#309 behaviour.
   */
  private async readTenantRates(
    ownerId: string,
  ): Promise<{ serviceChargeRate: number; taxRate: number }> {
    try {
      const row = await this.prisma.user.findUnique({
        where: { id: ownerId },
        select: { serviceChargeRate: true, taxRate: true },
      });
      return {
        serviceChargeRate: num(row?.serviceChargeRate),
        taxRate: num(row?.taxRate),
      };
    } catch (err) {
      this.logger.warn(
        `Tenant rates unreadable for owner ${ownerId}: ${String(err)}`,
      );
      return { serviceChargeRate: 0, taxRate: 0 };
    }
  }

  async createPublicOrder(
    slug: string,
    dto: CreatePublicOrderDto,
  ): Promise<OrderCreateResponse> {
    const menu = await this.menuRepo.findMenuBySlug(slug, dto.lang);
    if (!menu) {
      throw new NotFoundException('order.menu_not_found');
    }
    // A plan belongs to the business, never to the customer placing the order,
    // so the gate reads `menu.userId` — the owner of the menu this order is
    // for. This route has no signed-in customer to read an id from, and before
    // this check nothing has been written or even costed.
    await this.planLimits.assertFeatureAllowed(menu.userId, 'orders');
    // #205: the business may take only some order types. Nothing configured
    // accepts every type, and an unreadable settings row counts as nothing.
    const settings = await this.readOrderSettings(menu.userId);
    const orderTypes = resolveOrderTypes(settings?.ordering_methods ?? []);
    if (!(orderTypes as readonly string[]).includes(dto.type)) {
      throw new BadRequestException('order.ordering_method_disabled');
    }
    // QR orders are attributed to the register on duty; the customer never
    // chooses one and cannot forge one.
    const cashRegisterId = await this.resolveOrderRegister(menu.userId);
    const created = await this.createOrderFromMenu(
      menu.userId,
      menu,
      dto,
      dto.source ?? 'qr',
      cashRegisterId ? { cashRegisterId } : undefined,
    );
    await this.invalidateOrderCaches(menu.userId);
    return created;
  }

  async create(
    userId: string,
    dto: CreateManualOrderDto,
  ): Promise<OrderCreateResponse> {
    return this.createManualOrder(userId, dto);
  }

  async createOrder(
    userId: string,
    dto: CreateManualOrderDto,
  ): Promise<OrderCreateResponse> {
    return this.createManualOrder(userId, dto);
  }

  /**
   * #290: the replay key of a create request, with the fingerprint of the
   * validated body. Null when the caller sent no key: no lookup, no column.
   */
  private idempotencyFor(
    dto: CreateManualOrderDto,
  ): { key: string; fingerprint: string } | null {
    const key = dto.idempotencyKey;
    if (!key) return null;
    return { key, fingerprint: orderIdempotencyFingerprint(dto) };
  }

  /**
   * #290: answers a create that already ran with this key.
   *
   * Returns null on a first submission and the caller continues the normal
   * create. A prior order is replayed through the same response mapper as a
   * fresh create with NO side effects: no order number, no discount
   * reservation, no customer resolution, no debt row, no notification, no
   * cache invalidation. The tenant is part of the lookup, so business B never
   * sees business A's key. An employee only replays an order on their own
   * registers (404 first, never 409: a key must not confirm an order they may
   * not see), and the open-shift check is not re-run. The same key with a
   * different payload is a 409.
   */
  private async replayOrConflict(
    ownerId: string,
    dto: CreateManualOrderDto,
    employeeId?: string,
  ): Promise<OrderCreateResponse | null> {
    const idempotency = this.idempotencyFor(dto);
    if (!idempotency) return null;
    const prior = await this.orderRepo.findByIdempotencyKey(
      ownerId,
      idempotency.key,
    );
    if (!prior) return null;
    return this.replayOf(prior, idempotency.fingerprint, employeeId);
  }

  /** The shared replay rules: register scope first, then the payload check. */
  private async replayOf(
    prior: OrderRow,
    fingerprint: string,
    employeeId?: string,
  ): Promise<OrderCreateResponse> {
    if (employeeId) {
      this.assertEmployeeRegisterAccess(
        prior,
        await this.employeeRegisterIds(employeeId),
      );
    }
    if (str(prior.idempotencyFingerprint) !== fingerprint) {
      throw new ConflictException('order.create_idempotency_conflict');
    }
    // The order AS STORED NOW (its status may have moved) and its original
    // tracking token: the same mapper a first create uses.
    return this.toCreateResponse(prior);
  }

  async createManualOrder(
    userId: string,
    dto: CreateManualOrderDto,
  ): Promise<OrderCreateResponse> {
    await this.planLimits.assertFeatureAllowed(userId, 'orders');

    // #290: a retried submit answers the order its key already created.
    const replay = await this.replayOrConflict(userId, dto);
    if (replay) return replay;

    const menu = await this.resolveOwnerMenu(userId, dto);

    // paymentMethod is optional; when present it is stored, and `credit` still
    // requires a customerPhone (else order.credit_phone_required). Validate it
    // before any register lookup so a bad body writes and reads nothing.
    const paymentMethod = dto.paymentMethod;
    if (
      paymentMethod !== undefined &&
      paymentMethod !== null &&
      !(ORDER_PAYMENT_METHODS as readonly string[]).includes(paymentMethod)
    ) {
      throw new BadRequestException('order.payment_required');
    }
    // #205: a cash/card order the business does not accept is refused before
    // the credit/register checks, and `credit` is always accepted. Nothing
    // configured (or an unreadable settings row) accepts everything.
    if (paymentMethod) {
      const settings = await this.readOrderSettings(userId);
      if (
        !isOrderPaymentMethodAllowed(
          paymentMethod,
          settings?.payment_methods ?? [],
        )
      ) {
        throw new BadRequestException('order.payment_method_disabled');
      }
    }
    if (paymentMethod === 'credit' && !dto.customerPhone?.trim()) {
      throw new BadRequestException('order.credit_phone_required');
    }

    // Owner flow (#143 contract): cashRegisterId is optional. When present
    // it must be an owned active register (else cash_register.not_found) and
    // is attached to the order. When absent the order still belongs to a
    // register — the one on duty — so every order has an owner-visible
    // register; a business with no register at all keeps the legacy unlinked
    // order.
    let cashRegisterId: string | undefined;
    if (dto.cashRegisterId !== undefined && dto.cashRegisterId !== null) {
      const registerUuid = toUuidOrNull(dto.cashRegisterId);
      if (!registerUuid) {
        throw new NotFoundException('cash_register.not_found');
      }
      const register = await this.prisma.cashRegister.findFirst({
        where: { id: registerUuid, ownerId: userId, isActive: true },
        select: { id: true },
      });
      if (!register) {
        throw new NotFoundException('cash_register.not_found');
      }
      cashRegisterId = register.id;
    } else {
      cashRegisterId = await this.resolveOrderRegister(userId);
    }

    const source = (dto as { source?: string }).source ?? 'owner';
    const extra = {
      ...(cashRegisterId ? { cashRegisterId } : {}),
      ...(paymentMethod ? { paymentMethod } : {}),
      // #323: redemption is staff-only. The public storefront has no verified
      // customer identity, so only an authenticated owner/cashier call may
      // spend points.
      allowRedeem: true,
    };
    const created = await this.createOrderFromMenu(
      userId,
      menu,
      dto,
      source,
      extra,
    );
    await this.invalidateOrderCaches(userId);
    return created;
  }

  /**
   * Cashier order (#143): an employee-role caller creates an order on their
   * own OPEN register. The register is server-resolved from the open shift —
   * a client-sent cashRegisterId is ignored — and `paymentMethod` is locked
   * here for the reporting slices (#141).
   */
  async createCashierOrder(
    ownerId: string,
    employeeId: string,
    dto: CreateManualOrderDto,
  ): Promise<OrderCreateResponse> {
    await this.planLimits.assertFeatureAllowed(ownerId, 'orders');

    // #290: a retried cashier submit replays the order its key created,
    // scoped to the employee's registers, before any payment/shift check.
    const replay = await this.replayOrConflict(ownerId, dto, employeeId);
    if (replay) return replay;

    const paymentMethod = dto.paymentMethod;
    if (
      !paymentMethod ||
      !(ORDER_PAYMENT_METHODS as readonly string[]).includes(paymentMethod)
    ) {
      throw new BadRequestException('order.payment_required');
    }
    // #205: the cashier may take only the payment methods the business
    // accepts. `credit` is always accepted, and nothing configured (or an
    // unreadable settings row) accepts everything.
    const settings = await this.readOrderSettings(ownerId);
    if (
      !isOrderPaymentMethodAllowed(
        paymentMethod,
        settings?.payment_methods ?? [],
      )
    ) {
      throw new BadRequestException('order.payment_method_disabled');
    }
    // A credit order without a phone is an unnamed debt the ledger (#141/6)
    // could never collect — reject it at the wire root, not downstream.
    if (paymentMethod === 'credit' && !dto.customerPhone?.trim()) {
      throw new BadRequestException('order.credit_phone_required');
    }

    const { shift } = await this.shiftService.getOpenShift(employeeId);
    const open = shift as {
      ownerId?: string;
      cashRegisterId?: string;
    } | null;
    const cashRegisterId = open?.cashRegisterId
      ? String(open.cashRegisterId)
      : '';
    if (!open || !cashRegisterId || String(open.ownerId ?? '') !== ownerId) {
      throw new BadRequestException('shift.no_open_shift');
    }

    const menu = await this.resolveOwnerMenu(ownerId, dto);
    const created = await this.createOrderFromMenu(ownerId, menu, dto, 'pos', {
      employeeId,
      cashRegisterId,
      paymentMethod,
      allowRedeem: true,
    });
    await this.invalidateOrderCaches(ownerId);
    return created;
  }

  /**
   * Ledger hook (#152): exactly one debt row per credit order.
   *
   * Called from `createOrderFromMenu` right after the order is persisted,
   * whenever the locked `paymentMethod` is `'credit'` — the cashier flow
   * always locks one, the owner-manual flow forwards one when the caller
   * sends it. The public flow never can, so it grows no row. A pre-existing
   * row is returned untouched — never re-created — so a retried creation
   * keeps the single original row.
   */
  async createDebtForCreditOrder(
    ownerId: string,
    orderId: string,
    customerPhone: string,
    total: number,
    tx?: Prisma.TransactionClient,
    customerId?: string,
  ): Promise<CustomerDebtRow> {
    const existing = await this.orderRepo.findDebtByOrderId(orderId, tx);
    if (existing) return existing;
    return this.orderRepo.createDebt(
      { userId: ownerId, orderId, customerPhone, total, customerId },
      tx,
    );
  }

  /**
   * Records one owner payment against a credit order's ledger row (#152).
   *
   * Ownership is reported as absence, never `Forbidden`: a missing row reads
   * as `debt_not_found`, a row owned by another business as
   * `order_not_found`. An employee caller is pinned to their assigned
   * registers (#201) with the same 404 rule as every other order read, and a
   * successful payment appends one audit row in the same transaction. `paid`
   * only grows — settling the last rial zeroes the balance but keeps the row
   * as the payment history.
   */
  async settleDebt(
    ownerId: string,
    orderId: string,
    amount: number,
    employeeId?: string,
  ): Promise<CustomerDebtView> {
    await this.planLimits.assertFeatureAllowed(ownerId, 'orders');

    const debt = await this.orderRepo.findDebtByOrderId(orderId);
    if (!debt) {
      throw new NotFoundException('order.debt_not_found');
    }
    if (idStr(debt.userId) !== ownerId) {
      throw new NotFoundException('order.order_not_found');
    }
    // A cancelled order's debt is void (#198): refuse before any amount or
    // balance check, so nothing can ever be recorded against it. The order is
    // also what carries the register the employee scope below checks.
    const order = await this.orderRepo.findById(orderId);
    if (employeeId) {
      // Register scope (#201): an order outside the employee's assigned
      // registers is absent for them (404, never 403) and nothing is written.
      this.assertEmployeeRegisterAccess(
        order ?? {},
        await this.employeeRegisterIds(employeeId),
      );
    }
    if (order && str(order.status) === 'cancelled') {
      throw new BadRequestException('order.debt_voided');
    }
    const total = num(debt.total);
    const paid = num(debt.paid);
    const balance = total - paid;
    if (balance <= 0) {
      throw new BadRequestException('order.debt_already_settled');
    }
    if (!Number.isFinite(amount) || amount <= 0 || amount > balance) {
      throw new BadRequestException('order.settle_amount_invalid');
    }
    // The increment is guarded in the same statement: a concurrent settlement
    // can never push `paid` past `total`, even if both callers passed the
    // read above. The audit row shares this transaction (#201), so a ledger
    // move is never committed without its trail, nor audited without moving.
    const updated = await this.prisma.$transaction(async (tx) => {
      if (employeeId) {
        // Re-check inside the transaction: an unassignment that committed
        // between the read above and this write must not let the payment
        // through (404, never 403, and nothing written).
        this.assertEmployeeRegisterAccess(
          (await this.orderRepo.findById(orderId, tx)) ?? {},
          await this.employeeRegisterIds(employeeId, tx),
        );
      }
      const row = await this.orderRepo.incrementDebtPaid(
        orderId,
        ownerId,
        amount,
        tx,
      );
      if (!row) return null;
      const paidAfter = num(row.paid);
      const totalAfter = num(row.total);
      await this.auditService.record(
        {
          // The AuditLog actor FK points at a User; an employee is an
          // Employee row, so the tenant owner is the actor and the employee
          // who took the payment is recorded in the details.
          actorId: ownerId,
          ownerId,
          action: 'order.debt_settled',
          targetType: 'order',
          targetId: orderId,
          details: {
            orderId,
            amount,
            total: totalAfter,
            paid: paidAfter,
            balance: totalAfter - paidAfter,
            ...(employeeId ? { employeeId } : {}),
          },
        },
        tx,
      );
      return row;
    });
    if (!updated) {
      const fresh = await this.orderRepo.findDebtByOrderId(orderId);
      if (!fresh || idStr(fresh.userId) !== ownerId) {
        throw new NotFoundException('order.order_not_found');
      }
      // A cancellation that committed between the read and the guarded
      // increment voids the debt; report that instead of a generic amount error.
      const freshOrder = await this.orderRepo.findById(orderId);
      if (freshOrder && str(freshOrder.status) === 'cancelled') {
        throw new BadRequestException('order.debt_voided');
      }
      if (num(fresh.total) - num(fresh.paid) <= 0) {
        throw new BadRequestException('order.debt_already_settled');
      }
      throw new BadRequestException('order.settle_amount_invalid');
    }
    const paidAfter = num(updated.paid);
    const totalAfter = num(updated.total);
    return {
      orderId: idStr(updated.orderId),
      customerPhone: str(updated.customerPhone),
      total: totalAfter,
      paid: paidAfter,
      balance: totalAfter - paidAfter,
    };
  }

  /**
   * Records one refund against an order (#198).
   *
   * The money cap is the order's paid base (`paidBaseFor`): a credit order
   * can return only what the customer actually paid, everything else returns
   * the order total. The write runs in one transaction whose first statement
   * locks the order row, so a refund, a public cancellation and a cancel
   * status change serialize and stock is given back at most once.
   *
   * Ownership is reported as absence, never `Forbidden`: a missing or foreign
   * order is `order_not_found` (404), also for an employee whose registers do
   * not include it. `(orderId, idempotencyKey)` makes a retry a replay rather
   * than a second refund; the same key with another amount is a 409.
   */
  async refundOrder(
    ownerId: string,
    dto: RefundOrderDto,
    actor: RefundActor = {},
  ): Promise<OrderRefundResponse> {
    await this.planLimits.assertFeatureAllowed(ownerId, 'orders');
    const orderId = dto.orderId;
    const amount = dto.amount;
    const reason = dto.reason?.trim() ?? '';
    const key = dto.idempotencyKey;
    const employeeId = actor.employeeId;

    let outcome: {
      row: OrderRefundRow;
      orderNumber: string;
      total: number;
      paid: number;
      /** The order's refunded total NOW (the row's on a fresh write). */
      refundedTotal: number;
      replayed: boolean;
    };
    try {
      outcome = await this.prisma.$transaction(async (tx) => {
        // FIRST statement: serialize with every other stock-reversing
        // transaction on this order (refund, public cancel, cancel status).
        await this.orderRepo.lockOrder(orderId, tx);
        // Re-read AFTER the lock: the row is stable now, and a foreign or
        // vanished order is absent (404, never 403).
        const order = await this.orderRepo.findOwnedById(ownerId, orderId, tx);
        if (!order) {
          throw new NotFoundException('order.order_not_found');
        }
        if (employeeId) {
          // Register scope: an order outside the employee's registers is
          // absent for them, and nothing is written.
          this.assertEmployeeRegisterAccess(
            order,
            await this.employeeRegisterIds(employeeId, tx),
          );
        }
        const paid = await this.paidBaseFor(order, tx);
        // A retry finds its own row before any cap check: the original refund
        // may have consumed the whole balance, and a replay must still answer
        // 200 instead of "amount invalid".
        const prior = await this.orderRepo.findRefundByKey(orderId, key, tx);
        if (prior) {
          if (prior.amount !== amount) {
            throw new ConflictException('order.refund_idempotency_conflict');
          }
          return {
            row: prior,
            orderNumber: str(order.orderNumber),
            total: num(order.total),
            paid,
            // A replay reports the order as it is now, not as it was when
            // the original row was written: later refunds must not make
            // `refundable`/`fullyRefunded` stale.
            refundedTotal: num(order.refundedTotal),
            replayed: true,
          };
        }
        if (amount > paid - num(order.refundedTotal)) {
          throw new BadRequestException('order.refund_amount_invalid');
        }
        // Guard and increment are one statement: concurrent refunds serialize
        // here even if both passed the read above.
        const updated = await this.orderRepo.incrementRefundedTotal(
          orderId,
          ownerId,
          amount,
          paid,
          tx,
        );
        if (!updated) {
          // Lost the race, or the order changed hands: re-read to answer 404
          // for a missing/foreign order and 400 for a shrunken balance.
          const fresh = await this.orderRepo.findOwnedById(
            ownerId,
            orderId,
            tx,
          );
          if (!fresh) {
            throw new NotFoundException('order.order_not_found');
          }
          throw new BadRequestException('order.refund_amount_invalid');
        }
        // Stock is given back at most once, and only when the order is
        // refunded in full: a partial refund leaves the kitchen's
        // consumption in place. The locked re-read is the authority on
        // whether debits still exist, so a prior cancellation already
        // cleared them and this is a no-op.
        const fullyRefunded =
          num(updated.total) > 0 &&
          num(updated.refundedTotal) >= num(updated.total);
        let stockReversed = false;
        if (fullyRefunded && (order.stockDebit?.length ?? 0) > 0) {
          const credited = await this.returnOutstandingDebits(
            ownerId,
            order,
            'ORDER_REFUND',
            tx,
            'order.refund_stock_reversal_failed',
          );
          if (credited) {
            await this.orderRepo.deleteStockDebits(orderId, tx);
            stockReversed = true;
          }
        }
        const refund = await this.orderRepo.createRefund(
          {
            orderId,
            userId: ownerId,
            amount,
            reason,
            // Who asked: an employee id has no User FK and is kept here, the
            // same way the audit details keep it.
            actorId: employeeId ?? ownerId,
            actorRole: actor.actorRole ?? 'user',
            idempotencyKey: key,
            refundedAfter: num(updated.refundedTotal),
            stockReversed,
          },
          tx,
        );
        // The ledger row and its audit row share the transaction: a refund is
        // never committed without its trail, nor audited without happening.
        await this.auditService.record(
          {
            actorId: ownerId,
            ownerId,
            action: 'order.refund_created',
            targetType: 'order',
            targetId: orderId,
            details: {
              refundId: refund.id,
              amount,
              reason,
              refundedTotal: num(updated.refundedTotal),
              fullyRefunded,
              stockReversed,
              ...(employeeId ? { employeeId } : {}),
            },
            ...(actor.requestId ? { requestId: actor.requestId } : {}),
          },
          tx,
        );
        return {
          row: refund,
          orderNumber: str(updated.orderNumber),
          total: num(updated.total),
          paid,
          refundedTotal: num(updated.refundedTotal),
          replayed: false,
        };
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      // Two first-time requests with the same key raced: the loser's whole
      // transaction rolled back (no increment, no audit) and it reads the
      // winner's row instead of writing a second one.
      const existing = await this.orderRepo.findRefundByKey(orderId, key);
      if (!existing) throw err;
      if (existing.amount !== amount) {
        throw new ConflictException('order.refund_idempotency_conflict');
      }
      const order = await this.orderRepo.findOwnedById(ownerId, orderId);
      if (!order) {
        throw new NotFoundException('order.order_not_found');
      }
      outcome = {
        row: existing,
        orderNumber: str(order.orderNumber),
        total: num(order.total),
        paid: await this.paidBaseFor(order),
        // Same rule as the pre-check replay: the current order state.
        refundedTotal: num(order.refundedTotal),
        replayed: true,
      };
    }

    const response = this.toRefundResponse({
      refundId: outcome.row.id,
      orderId,
      orderNumber: outcome.orderNumber,
      amount: outcome.row.amount,
      reason: outcome.row.reason,
      refundedTotal: outcome.row.refundedAfter,
      currentRefundedTotal: outcome.refundedTotal,
      paid: outcome.paid,
      total: outcome.total,
      stockReversed: outcome.row.stockReversed,
      createdAt: outcome.row.createdAt,
    });
    // A replay wrote nothing: there is no cached projection to invalidate.
    if (!outcome.replayed) {
      await this.invalidateOrderCaches(ownerId);
    }
    return response;
  }

  /**
   * Registers one tender against an order (#310).
   *
   * The order's tender rows are its payment ledger: their sum is `paidAmount`
   * (gross — a refund or a debt settlement never changes it) and the order is
   * paid once that sum reaches its total. One transaction, whose first
   * statement locks the order row, serialises tenders with each other and with
   * every stock-reversing path, so a failed tender writes nothing at all: no
   * row, no debt move, no status move, no audit.
   *
   * Ownership is reported as absence, never `Forbidden`: a missing or foreign
   * order is `order_not_found` (404), also for an employee whose registers do
   * not include it. `(orderId, idempotencyKey)` makes a retry a replay rather
   * than a second payment; the same key with another amount or method is a
   * 409, never a second row.
   */
  async registerTender(
    ownerId: string,
    dto: RegisterTenderDto,
    actor: TenderActor = {},
  ): Promise<OrderTenderResponse> {
    await this.planLimits.assertFeatureAllowed(ownerId, 'orders');
    const orderId = dto.orderId;
    const amount = dto.amount;
    const method = dto.method;
    // The DTO trims; an empty reference is "no reference", never ''.
    const gatewayRef = dto.gatewayRef?.trim() || undefined;
    const key = dto.idempotencyKey;
    const employeeId = actor.employeeId;

    let outcome: {
      tender: OrderTenderRow;
      order: OrderRow;
      /** Sum of the order's tenders now (after this call on a fresh write). */
      paidAmount: number;
      completed: boolean;
      replayed: boolean;
    };
    try {
      outcome = await this.prisma.$transaction(async (tx) => {
        // FIRST statement: serialize with every other money/stock write on
        // this order (tender, refund, public cancel, cancel status).
        await this.orderRepo.lockOrder(orderId, tx);
        // Re-read AFTER the lock: the row is stable now, and a foreign or
        // vanished order is absent (404, never 403).
        const order = await this.orderRepo.findOwnedById(ownerId, orderId, tx);
        if (!order) {
          throw new NotFoundException('order.order_not_found');
        }
        if (employeeId) {
          // Register scope: an order outside the employee's registers is
          // absent for them, and nothing is written.
          this.assertEmployeeRegisterAccess(
            order,
            await this.employeeRegisterIds(employeeId, tx),
          );
        }
        // #311: `online` money is written only by the verified payment
        // callback (POST /order/payment/verify). Refused after ownership
        // resolution and before any write, so a caller can never declare a
        // gateway authority as paid.
        if (method === 'online') {
          throw new BadRequestException(
            'order.tender_online_requires_verification',
          );
        }
        // A retry finds its own row before any cap check: the original tender
        // may have consumed the whole balance, and a replay must still answer
        // 201 instead of "amount invalid".
        const prior = await this.orderRepo.findTenderByKey(orderId, key, tx);
        const paidBefore = await this.orderRepo.sumTenderAmount(orderId, tx);
        if (prior) {
          if (prior.amount !== amount || prior.method !== method) {
            throw new ConflictException('order.tender_idempotency_conflict');
          }
          return {
            tender: prior,
            order,
            paidAmount: paidBefore,
            completed: false,
            replayed: true,
          };
        }
        // A cancelled order is terminal: refused before any amount check so
        // the caller learns why instead of "amount invalid".
        if (order.status === 'cancelled') {
          throw new BadRequestException('order.tender_order_cancelled');
        }
        const total = num(order.total);
        const remaining = Math.max(0, total - paidBefore);
        if (remaining === 0) {
          throw new BadRequestException('order.tender_already_paid');
        }
        // No change-due field exists: the ledger invariant is
        // paidAmount <= total, so an over-tender is rejected, never kept.
        if (!Number.isInteger(amount) || amount < 1 || amount > remaining) {
          throw new BadRequestException('order.tender_amount_invalid');
        }
        if (method === 'credit') {
          // Credit is the collection path of exactly the debt row the order
          // opened at creation. It never writes that row: it is a receivable.
          // The cap is read under a row lock: a settlement raises `paid`
          // without taking the order lock, so a plain read could pass while
          // one commits and the tender would exceed the outstanding balance.
          const locked = await this.orderRepo.lockDebtByOrderId(orderId, tx);
          if (!locked) {
            throw new BadRequestException('order.tender_credit_unavailable');
          }
          const balance = num(locked.total) - num(locked.paid);
          if (amount > balance) {
            throw new BadRequestException('order.tender_amount_invalid');
          }
        } else {
          const debt = await this.orderRepo.findDebtByOrderId(orderId, tx);
          if (debt) {
            // Collected money reduces the tab in the same transaction, so the
            // balance always equals the still-owed credit part. The guarded
            // increment matching nothing rolls the tender back.
            const updated = await this.orderRepo.incrementDebtPaid(
              orderId,
              ownerId,
              amount,
              tx,
            );
            if (!updated) {
              throw new BadRequestException('order.tender_amount_invalid');
            }
          }
        }
        const tender = await this.orderRepo.createTender(
          {
            orderId,
            userId: ownerId,
            method,
            amount,
            ...(gatewayRef ? { gatewayRef } : {}),
            idempotencyKey: key,
            // Who asked: an employee id has no User FK and is kept here, the
            // same way the audit details keep it.
            actorId: employeeId ?? ownerId,
            actorRole: actor.actorRole ?? 'user',
          },
          tx,
        );
        const paidAmount = paidBefore + amount;
        const isPaid = paidAmount >= total;
        // Completion is only ever served -> completed, through the existing
        // rule: a tender never forces an order past the kitchen flow. Every
        // other status keeps its own transition (POST /order/status).
        let completed = false;
        if (
          isPaid &&
          order.status === 'served' &&
          isValidTransition('served', 'completed')
        ) {
          const changed = await this.orderRepo.applyStatusChange(
            orderId,
            ownerId,
            {
              status: 'completed',
              from: 'served',
              history: {
                from: 'served',
                to: 'completed',
                at: new Date(),
                by: employeeId ?? ownerId,
                note: '',
              },
            },
            tx,
          );
          if (!changed) {
            // The row is locked and was served a moment ago: a lost CAS here
            // is a broken invariant, and silence would leave the order open
            // while reporting it paid.
            throw new BadRequestException('order.invalid_status_transition');
          }
          completed = true;
          // #322: the completion just committed inside this transaction;
          // earning shares it so points and status succeed or roll back
          // together. The plan gate inside never refuses the completion.
          await this.loyaltyService.earnForCompletedOrder(tx, order);
        }
        // The ledger row and its audit row share the transaction: a tender is
        // never committed without its trail, nor audited without happening.
        await this.auditService.record(
          {
            actorId: ownerId,
            ownerId,
            action: 'order.tender_registered',
            targetType: 'order',
            targetId: orderId,
            details: {
              tenderId: tender.id,
              orderId,
              method,
              amount,
              paidAmount,
              remaining: Math.max(0, total - paidAmount),
              isPaid,
              ...(gatewayRef ? { gatewayRef } : {}),
              ...(employeeId ? { employeeId } : {}),
              ...(completed
                ? { statusFrom: 'served', statusTo: 'completed' }
                : {}),
            },
            ...(actor.requestId ? { requestId: actor.requestId } : {}),
          },
          tx,
        );
        return { tender, order, paidAmount, completed, replayed: false };
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      // Two first-time requests with the same key raced: the loser's whole
      // transaction rolled back (no tender, no debt move, no audit) and it
      // reads the winner's row instead of writing a second one.
      const existing = await this.orderRepo.findTenderByKey(orderId, key);
      if (!existing) throw err;
      if (existing.amount !== amount || existing.method !== method) {
        throw new ConflictException('order.tender_idempotency_conflict');
      }
      const order = await this.orderRepo.findOwnedById(ownerId, orderId);
      if (!order) {
        throw new NotFoundException('order.order_not_found');
      }
      outcome = {
        tender: existing,
        order,
        paidAmount: await this.orderRepo.sumTenderAmount(orderId),
        completed: false,
        replayed: true,
      };
    }

    const response = this.toTenderResponse({
      tender: outcome.tender,
      orderNumber: str(outcome.order.orderNumber),
      total: num(outcome.order.total),
      paidAmount: outcome.paidAmount,
      // A replay reports the order as it is NOW; a fresh write that completed
      // it is `completed` even though the locked read still said `served`.
      status: outcome.completed ? 'completed' : str(outcome.order.status),
    });
    // A replay wrote nothing: there is no cached projection to invalidate.
    if (!outcome.replayed) {
      await this.invalidateOrderCaches(ownerId);
    }
    // A tender that completed the order is a committed status move: announce
    // it exactly like changeStatus does, and never on a replay (which writes
    // nothing and can never complete).
    if (outcome.completed) {
      this.notifyOrderStatusChanged(ownerId, {
        ...outcome.order,
        status: 'completed',
      });
    }
    return response;
  }

  // ------------------------------------------- online order payment (#311)

  /**
   * Starts one online payment for an order (#311, slice 3 of #228).
   *
   * The charged amount is the order's remaining balance, read under the same
   * order row lock `/order/tender` uses and never taken from the client. The
   * intent row is the payment's identity: its authority is what the callback
   * comes back with, and the tender is written only after the gateway
   * verifies it.
   *
   * Idempotent per balance: a retry that finds a pending intent for the same
   * remaining balance (already carrying an authority) answers it unchanged,
   * without a gateway call. A stale intent is superseded with a guarded
   * update, so a callback that resolved it meanwhile is never overwritten.
   * The gateway call runs OUTSIDE every transaction: a slow gateway must
   * never hold the order row lock.
   *
   * Ownership is reported as absence, never `Forbidden`: a missing or foreign
   * order is `order_not_found` (404), also for an employee whose registers do
   * not include it.
   */
  async initiateOrderPayment(
    ownerId: string,
    dto: InitiateOrderPaymentDto,
    actor: TenderActor = {},
  ): Promise<OrderPaymentInitiateResponse> {
    // Same plan gate as every other order write (registerTender, create,
    // settle). Verify is deliberately NOT gated: it is the public gateway
    // callback, and an expired plan must never fail a captured payment.
    await this.planLimits.assertFeatureAllowed(ownerId, 'orders');
    const orderId = dto.orderId;
    const employeeId = actor.employeeId;
    // The #4 guard: nothing is written when the gateway cannot be trusted
    // to charge real money.
    this.assertPaymentGatewayConfigured();

    const prepared = await this.prisma.$transaction(async (tx) => {
      // FIRST statement: serialize with every other money/stock write on
      // this order (tender, verify, refund, cancellation).
      await this.orderRepo.lockOrder(orderId, tx);
      // Re-read AFTER the lock: a foreign or vanished order is absent (404).
      const order = await this.orderRepo.findOwnedById(ownerId, orderId, tx);
      if (!order) {
        throw new NotFoundException('order.order_not_found');
      }
      if (employeeId) {
        // Register scope, exactly like registerTender: an order outside the
        // employee's registers is absent for them, and nothing is written.
        this.assertEmployeeRegisterAccess(
          order,
          await this.employeeRegisterIds(employeeId, tx),
        );
      }
      if (order.status === 'cancelled') {
        throw new BadRequestException('order.tender_order_cancelled');
      }
      const paidBefore = await this.orderRepo.sumTenderAmount(orderId, tx);
      const remaining = Math.max(0, num(order.total) - paidBefore);
      if (remaining === 0) {
        throw new BadRequestException('order.tender_already_paid');
      }
      const pending = await this.orderRepo.findLatestPendingPaymentIntent(
        orderId,
        tx,
      );
      if (pending && pending.authority && num(pending.amount) === remaining) {
        // Replay: the same live intent for the same balance, unchanged and
        // with no gateway call.
        return { order, intent: pending, remaining, replay: true };
      }
      if (pending) {
        // Superseded: the balance moved, or the authority was never attached
        // (a crashed initiate). Guarded, so a resolved intent is untouched.
        await this.orderRepo.failPaymentIntent(pending.id, undefined, tx);
      }
      const intent = await this.orderRepo.createPaymentIntent(
        { orderId, userId: ownerId, amount: remaining },
        tx,
      );
      return { order, intent, remaining, replay: false };
    });

    const orderNumber = str(prepared.order.orderNumber);
    if (prepared.replay) {
      return this.toPaymentInitiateResponse(prepared.intent, orderNumber);
    }

    let authority: string;
    try {
      const request = await this.zarinpal.requestPayment({
        amount: prepared.remaining,
        callbackUrl: `${this.paymentCallbackBase()}/order/payment/callback`,
        description: `avyd order ${orderNumber}`,
      });
      authority = request.authority;
    } catch {
      // No authority was obtained, so this intent can never be verified.
      await this.orderRepo.failPaymentIntent(prepared.intent.id);
      throw new BadRequestException('order.zarinpal_request_failed');
    }

    // Attach the authority to the still-pending intent. 0 means a callback
    // resolved it while the gateway was answering: the authority is real but
    // no longer belongs to a live intent.
    const attached = await this.orderRepo.attachPaymentIntentAuthority(
      prepared.intent.id,
      authority,
    );
    if (attached === 0) {
      throw new ConflictException('order.payment_pending');
    }

    return this.toPaymentInitiateResponse(
      { ...prepared.intent, authority },
      orderNumber,
    );
  }

  /**
   * Handles the gateway callback (#311): verifies one online payment and, only
   * when the gateway confirms it, writes the tender.
   *
   * Public by design: the customer's browser comes back from Zarinpal with no
   * session. `Authority` is the capability (a gateway token) and the ONLY
   * identifier: the intent is resolved by its unique authority, never by a
   * client-supplied order id. `Status` is advisory — absent is verified like
   * OK, and only `NOK` closes the intent early; the gateway's verify call is
   * what decides money in both cases.
   *
   * Every handled outcome answers 200 (paid or failed). A gateway outage
   * keeps the intent pending (retryable, 502); a `NOK` or a declined code
   * closes it as failed; a captured payment is written in one order-locked
   * transaction whose tender, intent claim and audit row commit together.
   */
  async verifyOrderPayment(
    dto: VerifyOrderPaymentDto,
  ): Promise<OrderPaymentVerifyResponse> {
    const authority = dto.Authority;
    const status = dto.Status;
    const intent = await this.orderRepo.findPaymentIntentByAuthority(authority);
    if (!intent) {
      throw new NotFoundException('order.payment_not_found');
    }

    // 1. Already paid: a replay answers the same, no gateway call, no writes.
    if (intent.status === 'verified') {
      return this.paidPaymentAnswer(intent);
    }
    // 2. Already failed: a NOK callback is a replay; anything else cannot
    // revive a closed intent.
    if (intent.status === 'failed') {
      if (status === 'NOK') return this.failedPaymentAnswer(intent);
      throw new ConflictException('order.payment_not_pending');
    }

    // 3. Pending.
    if (status === 'NOK') {
      // The customer cancelled or the gateway says it failed. Guarded: only
      // the callback that actually closes it answers the failed outcome.
      const closed = await this.orderRepo.failPaymentIntent(intent.id);
      if (closed === 0) {
        // Another callback resolved it meanwhile: answer its outcome.
        const fresh =
          await this.orderRepo.findPaymentIntentByAuthority(authority);
        if (fresh?.status === 'verified') return this.paidPaymentAnswer(fresh);
        if (fresh?.status === 'failed') return this.failedPaymentAnswer(fresh);
        throw new ConflictException('order.payment_not_pending');
      }
      return this.failedPaymentAnswer({ ...intent, status: 'failed' });
    }

    // OK or absent Status: the gateway verify decides, never the query string.
    // The sandbox guard leaves the intent untouched when it refuses.
    this.assertPaymentGatewayConfigured();

    let gateway: ZarinpalVerifyResult;
    try {
      // The STORED amount, not a client value: the gateway confirms exactly
      // what was requested.
      gateway = await this.zarinpal.verifyPayment({
        amount: num(intent.amount),
        authority,
      });
    } catch {
      // Keep it pending: verify is retryable, so a gateway outage never
      // strands a captured payment on a dead intent.
      throw new BadGatewayException('order.payment_verify_failed');
    }

    const refId = str(gateway.refId);
    if (gateway.code !== 100 && gateway.code !== 101) {
      // The gateway declined: close the intent and keep its reference.
      await this.orderRepo.failPaymentIntent(intent.id, refId || undefined);
      return this.failedPaymentAnswer({
        ...intent,
        status: 'failed',
        refId: refId || null,
      });
    }

    // Store the reference now, status still pending: if the tender
    // transaction below fails, a retry still has the gateway's answer.
    const stored = await this.orderRepo.storePaymentIntentRef(intent.id, refId);
    if (stored === 0) {
      // Decision: 0 means the intent moved under us (a concurrent callback
      // resolved it) while the gateway was answering. Never write a tender off
      // that stale read: answer the outcome that actually committed.
      const fresh =
        await this.orderRepo.findPaymentIntentByAuthority(authority);
      if (fresh?.status === 'verified') return this.paidPaymentAnswer(fresh);
      if (fresh?.status === 'failed') return this.failedPaymentAnswer(fresh);
      throw new ConflictException('order.payment_not_pending');
    }

    const outcome = await this.prisma.$transaction((tx) =>
      this.settleVerifiedPayment(intent, authority, refId, tx),
    );

    if (!outcome.replayed) {
      await this.invalidateOrderCaches(intent.userId);
      // A verified payment that completed the order is a committed status
      // move: announce it exactly like registerTender. Never on a replay.
      if (outcome.completed) {
        this.notifyOrderStatusChanged(intent.userId, {
          ...outcome.order,
          status: 'completed',
        });
      }
    }

    return this.toPaymentVerifyResponse({
      status: 'paid',
      orderId: idStr(intent.orderId),
      order: outcome.order,
      amount: num(intent.amount),
      paidAmount: outcome.paidAmount,
      orderStatus: outcome.completed ? 'completed' : str(outcome.order.status),
      tenderId: idStr(outcome.tender.id),
      ...(refId ? { refId } : {}),
    });
  }

  /**
   * The order-locked half of a verified callback (#311), inside one
   * transaction: tender, intent claim, optional completion and audit.
   *
   * Writes nothing on a replay (the tender key `online:<intentId>` already
   * exists) and rolls the whole transaction back on every conflict, so a
   * payment is never half-recorded.
   */
  private async settleVerifiedPayment(
    intent: OrderPaymentIntentRow,
    authority: string,
    refId: string,
    tx: Prisma.TransactionClient,
  ): Promise<{
    order: OrderRow;
    tender: OrderTenderRow;
    paidAmount: number;
    completed: boolean;
    replayed: boolean;
  }> {
    // FIRST statement: serialize with every other money/stock write.
    await this.orderRepo.lockOrder(intent.orderId, tx);
    const order = await this.orderRepo.findOwnedById(
      intent.userId,
      intent.orderId,
      tx,
    );
    if (!order) {
      throw new NotFoundException('order.order_not_found');
    }

    const prior = await this.orderRepo.findTenderByKey(
      intent.orderId,
      `online:${intent.id}`,
      tx,
    );
    if (prior) {
      // The `online:<intentId>` key is returned by initiate, so a client could
      // pre-claim it with an unrelated tender and make the callback look like
      // a replay without ever claiming the intent. Only this intent's own
      // online tender, carrying this gateway authority, is a credible replay.
      if (prior.method !== 'online' || prior.gatewayRef !== authority) {
        throw new ConflictException('order.payment_not_pending');
      }
      // A callback replay finds the tender it already wrote: no second row.
      return {
        order,
        tender: prior,
        paidAmount: await this.orderRepo.sumTenderAmount(intent.orderId, tx),
        completed: false,
        replayed: true,
      };
    }

    // A cancelled order is terminal: the intent stays pending (refunding the
    // captured charge is the owner's path) and nothing is written.
    if (order.status === 'cancelled') {
      throw new BadRequestException('order.tender_order_cancelled');
    }

    const paidBefore = await this.orderRepo.sumTenderAmount(intent.orderId, tx);
    const total = num(order.total);
    const remaining = Math.max(0, total - paidBefore);
    // The balance shrank below the verified amount (a cash tender came in
    // between): never overpay the ledger.
    if (remaining < num(intent.amount)) {
      throw new ConflictException('order.payment_amount_changed');
    }

    const debt = await this.orderRepo.findDebtByOrderId(intent.orderId, tx);
    if (debt) {
      // Collected money reduces the tab in the same transaction, exactly like
      // any other tender. The guarded increment matching nothing rolls the
      // tender back.
      const updated = await this.orderRepo.incrementDebtPaid(
        intent.orderId,
        intent.userId,
        num(intent.amount),
        tx,
      );
      if (!updated) {
        throw new ConflictException('order.payment_amount_changed');
      }
    }

    const tender = await this.orderRepo.createTender(
      {
        orderId: intent.orderId,
        userId: intent.userId,
        method: 'online',
        amount: num(intent.amount),
        gatewayRef: authority,
        idempotencyKey: `online:${intent.id}`,
        // The gateway is the actor: the customer paid without a staff member.
        actorId: intent.userId,
        actorRole: 'user',
      },
      tx,
    );

    // The intent and its tender commit together: a concurrent callback that
    // already claimed it rolls this whole transaction back.
    const claimed = await this.orderRepo.verifyPaymentIntent(
      intent.id,
      tender.id,
      tx,
    );
    if (claimed === 0) {
      throw new ConflictException('order.payment_not_pending');
    }

    const paidAmount = paidBefore + num(intent.amount);
    const isPaid = paidAmount >= total;
    // Same completion rule as registerTender: only ever served -> completed,
    // and never past the kitchen flow.
    let completed = false;
    if (
      isPaid &&
      order.status === 'served' &&
      isValidTransition('served', 'completed')
    ) {
      const changed = await this.orderRepo.applyStatusChange(
        intent.orderId,
        intent.userId,
        {
          status: 'completed',
          from: 'served',
          history: {
            from: 'served',
            to: 'completed',
            at: new Date(),
            by: intent.userId,
            note: '',
          },
        },
        tx,
      );
      if (!changed) {
        // Locked and served a moment ago: a lost CAS is a broken invariant.
        throw new BadRequestException('order.invalid_status_transition');
      }
      completed = true;
      // #322: same rule as the tender path: the verified payment completed the
      // order, so the customer is credited in this same transaction.
      await this.loyaltyService.earnForCompletedOrder(tx, order);
    }

    // The tender, the intent claim and their audit row share the transaction:
    // a payment is never committed without its trail, nor audited without
    // happening.
    await this.auditService.record(
      {
        actorId: intent.userId,
        ownerId: intent.userId,
        action: 'order.online_payment_verified',
        targetType: 'order',
        targetId: intent.orderId,
        details: {
          intentId: intent.id,
          authority,
          refId,
          tenderId: tender.id,
          amount: num(intent.amount),
          paidAmount,
          isPaid,
          ...(completed ? { statusFrom: 'served', statusTo: 'completed' } : {}),
        },
      },
      tx,
    );

    return { order, tender, paidAmount, completed, replayed: false };
  }

  /**
   * Read-only answer for an intent the gateway already verified (#311): the
   * stored tender and the order as it is now. Never writes, never calls the
   * gateway.
   */
  private async paidPaymentAnswer(
    intent: OrderPaymentIntentRow,
  ): Promise<OrderPaymentVerifyResponse> {
    const order = await this.orderRepo.findById(intent.orderId);
    const paidAmount = await this.orderRepo.sumTenderAmount(intent.orderId);
    const tenderId = str(intent.tenderId);
    return this.toPaymentVerifyResponse({
      status: 'paid',
      orderId: idStr(intent.orderId),
      order,
      amount: num(intent.amount),
      paidAmount,
      ...(tenderId ? { tenderId } : {}),
      ...(intent.refId ? { refId: str(intent.refId) } : {}),
    });
  }

  /** Read-only answer for a closed intent (#311): no tender, no status move. */
  private async failedPaymentAnswer(
    intent: OrderPaymentIntentRow,
  ): Promise<OrderPaymentVerifyResponse> {
    const order = await this.orderRepo.findById(intent.orderId);
    const paidAmount = await this.orderRepo.sumTenderAmount(intent.orderId);
    return this.toPaymentVerifyResponse({
      status: 'failed',
      orderId: idStr(intent.orderId),
      order,
      amount: num(intent.amount),
      paidAmount,
      ...(intent.refId ? { refId: str(intent.refId) } : {}),
    });
  }

  /**
   * #4 stays: a sandbox gateway accepts its own verify() as paid, so a
   * production process left in sandbox would activate real value for free.
   *
   * `DEPLOY_PROFILE=server-production` is the only production signal (read
   * from the backend's own process env, which its compose service passes);
   * on a laptop or the dev stack sandbox is the normal state and nothing
   * refuses. This deliberately does not weaken the other layers
   * (preflight.sh, the compose required env, ZarinpalService's own boot log) —
   * it is one more check at the money boundary.
   */
  private assertPaymentGatewayConfigured(): void {
    if (this.config.get<string>('DEPLOY_PROFILE') !== 'server-production') {
      return;
    }
    const merchantId = this.config.get<string>('ZARINPAL_MERCHANT_ID');
    const merchant = (merchantId ?? '').trim();
    const placeholder =
      merchant === '' || merchant === ZARINPAL_TEST_MERCHANT_ID;
    if (this.isZarinpalSandbox() || placeholder) {
      this.logger.error(
        'Zarinpal is in SANDBOX (or has no merchant id) under DEPLOY_PROFILE=server-production: refusing to start or verify an order payment. Set ZARINPAL_SANDBOX=false and a real ZARINPAL_MERCHANT_ID.',
      );
      throw new ServiceUnavailableException(
        'order.payment_gateway_not_configured',
      );
    }
  }

  /** ZarinpalService's exact sandbox rule: true, empty or absent = sandbox. */
  private isZarinpalSandbox(): boolean {
    const v = this.config.get<string>('ZARINPAL_SANDBOX');
    return v === undefined || v === null || v === '' || v === 'true';
  }

  /**
   * Customer-facing base URL: the same fallback chain as subscription.service
   * (FRONTEND_URL, then CORS_ORIGIN, then the local dev frontend), without a
   * trailing slash so path joins stay clean. No new env var.
   */
  private paymentCallbackBase(): string {
    return (
      this.config.get<string>('FRONTEND_URL') ||
      this.config.get<string>('CORS_ORIGIN') ||
      'http://localhost:3000'
    ).replace(/\/$/, '');
  }

  /** The initiate wire shape (#311). */
  private toPaymentInitiateResponse(
    intent: OrderPaymentIntentRow,
    orderNumber: string,
  ): OrderPaymentInitiateResponse {
    const authority = str(intent.authority);
    return {
      intentId: idStr(intent.id),
      orderId: idStr(intent.orderId),
      orderNumber,
      authority,
      paymentUrl: this.zarinpal.startPayUrl + authority,
      amount: num(intent.amount),
    };
  }

  /**
   * The verify wire shape (#311): the order's payment state as it is now,
   * plus the result-page redirect. `remaining`/`isPaid` are derived from the
   * gross tender sum, exactly like the tender route.
   */
  private toPaymentVerifyResponse(input: {
    status: 'paid' | 'failed';
    orderId: string;
    order: OrderRow | null;
    amount: number;
    paidAmount: number;
    orderStatus?: string;
    tenderId?: string;
    refId?: string;
  }): OrderPaymentVerifyResponse {
    const total = input.order ? num(input.order.total) : 0;
    const paidAmount = num(input.paidAmount);
    return {
      status: input.status,
      orderId: input.orderId,
      orderNumber: input.order ? str(input.order.orderNumber) : '',
      amount: num(input.amount),
      paidAmount,
      remaining: Math.max(0, total - paidAmount),
      isPaid: input.order ? paidAmount >= total : false,
      orderStatus:
        input.orderStatus ?? (input.order ? str(input.order.status) : ''),
      ...(input.tenderId ? { tenderId: input.tenderId } : {}),
      ...(input.refId ? { refId: input.refId } : {}),
      redirectUrl: `${this.paymentCallbackBase()}/order/payment/result?status=${input.status}&orderId=${input.orderId}`,
    };
  }

  /**
   * Ledger read (#153): list + detail with the payment history.
   * `balance` is always computed as `total - paid`, never stored, so it
   * cannot drift. Search matches the ledger key `customerPhone` and — after
   * the order join — `customerName`, so a phone query finds the row even
   * when the owner only remembers the number.
   *
   * An employee caller sees only the debts of orders on their assigned
   * registers (#201); `employeeId` is appended after the legacy positional
   * `page`/`limit` so no existing caller changes meaning.
   */
  async listDebts(
    ownerId: string,
    query?:
      | string
      | ListDebtDto
      | { search?: string; page?: number; limit?: number },
    page?: number,
    limit?: number,
    employeeId?: string,
  ) {
    await this.planLimits.assertFeatureAllowed(ownerId, 'orders');
    let search: string | undefined;
    let pageNum = page ?? 1;
    let pageSize = limit ?? 20;
    if (typeof query === 'string') {
      search = query;
    } else if (query) {
      search = query.search;
      if (query instanceof ListDebtDto) {
        pageNum = query.pageNumber;
        pageSize = query.pageSize;
      } else {
        if (query.page) pageNum = query.page;
        if (query.limit) pageSize = query.limit;
      }
    }
    if (page !== undefined) pageNum = page;
    if (limit !== undefined) pageSize = limit;

    // Employee scope (#201): `[]` is a real scope that matches nothing, so
    // an unassigned employee reads an empty ledger, never the whole tenant.
    const cashRegisterIds = employeeId
      ? await this.employeeRegisterIds(employeeId)
      : undefined;
    const { debts, total, totals } = await this.orderRepo.listDebts(ownerId, {
      search,
      page: pageNum,
      limit: pageSize,
      cashRegisterIds,
    });
    const items = debts.map((debt) => {
      const totalVal = num(debt.total);
      const paidVal = num(debt.paid);
      const order = debt.order;
      return {
        orderId: idStr(debt.orderId),
        customerPhone: str(debt.customerPhone),
        customerName: order ? str(order.customerName) : '',
        orderNumber: order ? str(order.orderNumber) : '',
        status: order ? str(order.status) : '',
        total: totalVal,
        paid: paidVal,
        balance: totalVal - paidVal,
      };
    });
    return { items, total, totals };
  }

  async getDebtDetail(ownerId: string, orderId: string, employeeId?: string) {
    await this.planLimits.assertFeatureAllowed(ownerId, 'orders');
    const debt = await this.orderRepo.findDebtByOrderId(orderId);
    if (!debt || idStr(debt.userId) !== ownerId) {
      throw new NotFoundException('order.debt_not_found');
    }
    const order = await this.requireOwnedOrder(ownerId, orderId);
    // Register scope (#201): same 404 rule as every other order read.
    if (employeeId) {
      this.assertEmployeeRegisterAccess(
        order,
        await this.employeeRegisterIds(employeeId),
      );
    }
    // A cancelled order's row is removed from the ledger view (#198): same
    // answer as a row that does not exist.
    if (str(order.status) === 'cancelled') {
      throw new NotFoundException('order.debt_not_found');
    }
    const response = this.toOwnerResponse(order);
    const total = num(debt.total);
    const paid = num(debt.paid);
    return {
      debt: {
        orderId: idStr(debt.orderId),
        customerPhone: str(debt.customerPhone),
        total,
        paid,
        balance: total - paid,
      },
      order: {
        orderNumber: response.orderNumber,
        customerName: response.customerName,
        customerPhone: response.customerPhone,
        total: response.total,
        status: response.status,
      },
      history: response.statusHistory,
    };
  }

  private async resolveOwnerMenu(
    userId: string,
    dto: CreateManualOrderDto,
  ): Promise<NonNullable<Awaited<ReturnType<MenuRepository['findMenuById']>>>> {
    let menu = null as Awaited<
      ReturnType<typeof this.menuRepo.findMenuById>
    > | null;
    if (dto.menuId) {
      menu = await this.menuRepo.findMenuById(dto.menuId);
    } else if (dto.slug) {
      menu = await this.menuRepo.findMenuBySlug(dto.slug, dto.lang);
    } else {
      const listed = await this.menuRepo.findMenusByUserId(userId, {
        limit: 1,
      });
      const first = listed.items?.[0];
      if (first?.id) {
        menu = await this.menuRepo.findMenuById(first.id);
      }
    }

    if (!menu) {
      throw new NotFoundException('order.menu_not_found');
    }
    if (idStr(menu.userId) !== userId) {
      throw new NotFoundException('order.menu_not_found');
    }
    return menu;
  }

  /**
   * #194: the CRM customer an order is attached to.
   *
   * An explicit `customerId` must belong to the same tenant; a foreign or
   * unknown one answers 404 with `customer.customer_not_found`, never 403.
   * Otherwise a phone resolves or creates the row inside that tenant, so two
   * businesses can hold the same phone without ever sharing a customer.
   * No id and no phone means no link, exactly like before this feature.
   *
   * Returns the customer's own phone as well: the credit ledger must be
   * written under the resolved customer, not under a separately typed phone
   * that may disagree with the id.
   */
  private async resolveOrderCustomer(
    ownerId: string,
    dto: CreateManualOrderDto,
    tx: Prisma.TransactionClient,
  ): Promise<{ id: string; phone: string } | undefined> {
    if (dto.customerId) {
      const customer = await this.customerService.requireOwned(
        ownerId,
        dto.customerId,
        tx,
      );
      return { id: customer.id, phone: customer.phone };
    }
    const phone = dto.customerPhone?.trim();
    if (!phone) return undefined;
    const id = await this.customerService.resolveOrCreateByPhone(
      ownerId,
      phone,
      dto.customerName?.trim() ?? '',
      tx,
    );
    // The upsert key is exactly this phone, so it is the row's phone.
    return { id, phone };
  }

  private async createOrderFromMenu(
    ownerId: string,
    menu: Awaited<ReturnType<typeof this.menuRepo.findMenuById>>,
    dto: CreateManualOrderDto,
    source: string,
    extra?: {
      employeeId?: string;
      cashRegisterId?: string;
      paymentMethod?: string;
      /**
       * #323: whether this caller may spend loyalty points. Only the
       * authenticated manual/cashier paths set it; the public QR route never
       * does, and the decision is this flag, never the DTO's `source`
       * (a public body may claim `source: 'owner'`).
       */
      allowRedeem?: boolean;
    },
  ): Promise<OrderCreateResponse> {
    if (!menu) {
      throw new NotFoundException('order.menu_not_found');
    }
    if (dto.type === 'dine_in' && !dto.table?.trim()) {
      throw new BadRequestException('order.table_required');
    }
    // #277: once the business has mapped its dining room, a submitted table
    // must be one of its ACTIVE tables and is stored under the canonical
    // label; a business with no tables keeps the legacy free text.
    const tableLabel = await this.tableService.resolveOrderTable(
      ownerId,
      dto.table,
    );

    const catalog = new Map<
      string,
      {
        name: string;
        price: number;
        available: boolean;
        optionGroups: {
          name: string;
          required: boolean;
          options: { name: string; priceDelta: number }[];
        }[];
      }
    >();
    for (const category of menu.categories ?? []) {
      for (const item of category.items ?? []) {
        const raw = item as unknown as Record<string, unknown>;
        catalog.set(item.id, {
          name: item.name,
          price: item.price,
          available: item.available,
          // A legacy item carries no groups: it reads as no options, never
          // null, so every line below can validate against a plain array.
          optionGroups: Array.isArray(raw.optionGroups)
            ? (
                raw.optionGroups as {
                  name: string;
                  required: boolean;
                  options: { name: string; priceDelta: number }[];
                }[]
              ).map((g) => ({
                name: str(g.name),
                required: g.required === true,
                options: (Array.isArray(g.options) ? g.options : []).map(
                  (o) => ({ name: str(o.name), priceDelta: num(o.priceDelta) }),
                ),
              }))
            : [],
        });
      }
    }

    // Merge repeated lines ONLY when the item and the canonical selections
    // are identical: two different customisations of one item stay separate
    // rows, so neither the stock check nor the ledger ever double-counts.
    // The key sorts the picks, so the same customisation in a different
    // payload order still merges into one row.
    const requested = new Map<
      string,
      {
        menuItemId: string;
        qty: number;
        selections: { groupName: string; optionName: string }[];
      }
    >();
    for (const req of dto.items as OrderLineInput[]) {
      const selections = [...(req.selections ?? [])].sort((a, b) =>
        a.groupName < b.groupName
          ? -1
          : a.groupName > b.groupName
            ? 1
            : a.optionName < b.optionName
              ? -1
              : a.optionName > b.optionName
                ? 1
                : 0,
      );
      const key = `${req.menuItemId}|${selections
        .map((s) => `${s.groupName}${s.optionName}`)
        .join('')}`;
      const existing = requested.get(key);
      if (existing) {
        existing.qty += req.qty;
      } else {
        requested.set(key, {
          menuItemId: req.menuItemId,
          qty: req.qty,
          selections,
        });
      }
    }

    // Option validation runs BEFORE the stock gate: a bad pick rejects the
    // whole order and nothing is persisted, not even a feasibility read.
    const lines = [...requested.values()].map(
      ({ menuItemId, qty, selections }) => {
        const found = catalog.get(menuItemId);
        if (!found) {
          throw new NotFoundException('order.item_not_found');
        }
        if (!found.available) {
          throw new BadRequestException('order.item_unavailable');
        }
        const seen = new Set<string>();
        for (const s of selections) {
          if (seen.has(s.groupName)) {
            throw new BadRequestException('order.invalid_option_selection');
          }
          seen.add(s.groupName);
          const group = found.optionGroups.find((g) => g.name === s.groupName);
          const option = group?.options.find((o) => o.name === s.optionName);
          if (!group || !option) {
            throw new BadRequestException('order.invalid_option_selection');
          }
        }
        for (const group of found.optionGroups) {
          if (group.required && !seen.has(group.name)) {
            throw new BadRequestException('order.required_option_missing');
          }
        }
        // The surcharge is resolved from the stored groups by name match —
        // the client never sends money, so a forged priceDelta cannot arrive.
        const selectedOptions = selections.map((s) => {
          const option = found.optionGroups
            .find((g) => g.name === s.groupName)
            ?.options.find((o) => o.name === s.optionName);
          return {
            groupName: s.groupName,
            optionName: s.optionName,
            priceDelta: num(option?.priceDelta),
          };
        });
        const surcharge = selectedOptions.reduce(
          (sum, s) => sum + s.priceDelta,
          0,
        );
        return {
          menuItemId,
          nameSnapshot: found.name,
          // The base price frozen alone: options ride in `selectedOptions`
          // and join the total below, exactly as the wire documents.
          unitPriceSnapshot: found.price,
          qty,
          lineTotal: (found.price + surcharge) * qty,
          selectedOptions,
        };
      },
    );

    const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
    // #197: a promo is resolved after line pricing and before the stock gate,
    // so an invalid code rejects the order before any feasibility read and a
    // valid one prices the total the stock/credit paths below then use.
    // Presence, not truthiness: a blank code is present and must be rejected as
    // invalid, never silently ignored.
    const applied =
      typeof dto.discountCode === 'string'
        ? await this.resolveOrderDiscount(ownerId, dto.discountCode, subtotal)
        : null;
    const discount = applied?.amount ?? 0;
    // #309: the receipt is priced on the discounted net. Both rates come from
    // the tenant row and are basis points (10000 = 100%); tax is computed on
    // the same net base as the service charge, never on top of it.
    const { serviceChargeRate, taxRate } = await this.readTenantRates(ownerId);
    const net = subtotal - discount;
    const serviceCharge = Math.round((net * serviceChargeRate) / 10000);
    const tax = Math.round((net * taxRate) / 10000);
    const tip = dto.tip ?? 0;
    const total = net + serviceCharge + tax + tip;

    const INT4_MAX = 2147483647;
    if (
      lines.some((l) => l.lineTotal > INT4_MAX) ||
      subtotal > INT4_MAX ||
      serviceCharge > INT4_MAX ||
      tax > INT4_MAX ||
      tip > INT4_MAX ||
      total > INT4_MAX
    ) {
      throw new BadRequestException('order.total_too_large');
    }

    // Two-phase stock gate: feasibility is verified BEFORE anything is
    // persisted, so a short order is rejected instead of half-created.
    await this.assertStockFeasible(ownerId, lines);

    const cancelToken = randomBytes(32).toString('hex');
    const lang =
      (menu as { lang?: string }).lang ?? menu.defaultLanguage ?? 'fa';
    // #290: the key and its fingerprint are computed from the DTO only, so
    // they are stable no matter what the resolution above produced.
    const idempotency = this.idempotencyFor(dto);

    // Backstop for the (already atomic) counter: on a unique collision for
    // {userId, orderNumber}, mint a fresh number and retry instead of 500ing.
    for (let attempt = 0; attempt < 3; attempt++) {
      const orderNumber = await this.orderRepo.nextOrderNumber(ownerId);
      try {
        const created = await this.prisma.$transaction(async (tx) => {
          // #197: reserve one use of the promo before writing the order. The
          // guard and the increment are one statement, so two concurrent
          // submits for the last use cannot both create an order; a zero count
          // throws, rolling the whole transaction back with nothing written.
          if (applied) {
            await this.reserveOrderDiscount(tx, applied);
          }
          // #194: the CRM link is resolved before the order write, in the
          // same transaction, so an order and its customer link commit or
          // roll back together.
          const customer = await this.resolveOrderCustomer(ownerId, dto, tx);
          // #323: points are priced by the tenant's redemption value and
          // debited with the order. The quote locks the customer row, so a
          // concurrent redemption of the same customer serializes here, and
          // the redeem row is written right after the order it belongs to.
          // A rejection throws inside the transaction: no order, no debit.
          // `allowRedeem` is the caller's decision: the public route leaves
          // it unset, so a crafted body carrying points spends nothing (the
          // DTO already strips the field there).
          const redeem =
            extra?.allowRedeem && dto.pointsToRedeem
              ? await this.loyaltyService.quoteRedemption(tx, {
                  userId: ownerId,
                  customerId: customer?.id ?? null,
                  points: dto.pointsToRedeem,
                  maxAmount: net,
                })
              : null;
          const order = await this.orderRepo.create(
            {
              userId: ownerId,
              menuId: menu.id ?? null,
              orderNumber,
              type: dto.type as OrderType,
              table: tableLabel,
              customerName: dto.customerName.trim(),
              customerPhone: dto.customerPhone?.trim() ?? '',
              lang,
              items: lines,
              subtotal,
              // The redeemed value lands in the existing discount/total
              // fields next to the promo: the receipt is one number, and the
              // earn flow's `subtotal - discount` base excludes it.
              discount: discount + (redeem?.amount ?? 0),
              serviceCharge,
              tax,
              tip,
              total: total - (redeem?.amount ?? 0),
              status: 'pending',
              notes: dto.notes?.trim() ?? '',
              source: source as OrderSource,
              cancelReason: '',
              cancelToken,
              ...(extra?.employeeId ? { employeeId: extra.employeeId } : {}),
              ...(extra?.cashRegisterId
                ? { cashRegisterId: extra.cashRegisterId }
                : {}),
              ...(extra?.paymentMethod
                ? {
                    paymentMethod: extra.paymentMethod as OrderPaymentMethod,
                  }
                : {}),
              ...(customer ? { customerId: customer.id } : {}),
              ...(applied
                ? { discountCode: applied.code, discountCodeId: applied.id }
                : {}),
              ...(idempotency
                ? {
                    idempotencyKey: idempotency.key,
                    idempotencyFingerprint: idempotency.fingerprint,
                  }
                : {}),
            },
            tx,
          );
          if (redeem) {
            await this.loyaltyService.recordRedemption(tx, order.id, redeem);
          }
          // #194: pre-existing ledger rows of this phone belong to the same
          // customer now. Only on the phone-resolution path: an explicit
          // customerId with a separately typed phone must never relink
          // another customer's debts. Tenant + phone are both in the filter.
          if (customer && !dto.customerId) {
            await this.customerService.linkDebtsByPhone(
              ownerId,
              customer.phone,
              customer.id,
              tx,
            );
          }
          if (extra?.paymentMethod === 'credit') {
            await this.createDebtForCreditOrder(
              ownerId,
              order.id,
              // The ledger row must belong to the resolved customer: with an
              // explicit id A and a differently typed phone B it records A's
              // phone, so phone and customerId can never disagree.
              customer?.phone ?? dto.customerPhone?.trim() ?? '',
              // The stored total, not the pre-redeem one: a credit order owes
              // exactly what its receipt says after the points discount.
              order.total,
              tx,
              customer?.id,
            );
          }
          return order;
        });
        // Committed: the order and its credit-debt row exist together. The
        // owner is told afterwards; a vendor failure never turns a placed
        // order into an error.
        this.notifyOrderCreated(idStr(ownerId), created);
        return this.toCreateResponse(created);
      } catch (err) {
        if (isUniqueViolation(err)) {
          const targets = uniqueViolationTargets(err);
          // #290: a lost (owner, key) race is a replay, never a retry. The
          // winner's transaction committed and this one rolled back entirely,
          // so re-reading it and applying the replay rules answers the
          // request; retrying would burn another order number and collide
          // again. An unknown target (the driver reported no meta.target) may
          // be either unique constraint: with a key sent, the key is the one a
          // retry could never fix, so it is resolved first.
          if (
            idempotency &&
            (targets === '' || targets.includes('idempotencyKey'))
          ) {
            const winner = await this.orderRepo.findByIdempotencyKey(
              ownerId,
              idempotency.key,
            );
            if (!winner) {
              // The collision proves a keyed row exists (or the target is
              // unreadable): never surface the raw P2002 as a 500.
              throw new ConflictException('order.create_idempotency_conflict');
            }
            return await this.replayOf(
              winner,
              idempotency.fingerprint,
              extra?.employeeId,
            );
          }
          // Only the order-number sequence keeps the 3-attempt retry. A
          // targetless collision with no key is that sequence: it is the only
          // unique constraint a keyless create can hit.
          if (
            (targets === '' || targets.includes('orderNumber')) &&
            attempt < 2
          ) {
            continue;
          }
        }
        throw err;
      }
    }
    throw new BadRequestException('order.order_not_created');
  }

  async cancelPublicOrder(
    orderId: string,
    cancelToken: string,
    reason?: string,
  ): Promise<OrderResponse> {
    // Existence oracle fix (#75): an unknown id and a wrong token must be
    // indistinguishable from the outside, so both answer 404 with the same
    // key. The constant-time compare is kept — it still runs before the
    // single throw, so the #30 timing fix stays intact.
    const updated = await this.prisma.$transaction(async (tx) => {
      // #198: a cancellation can give stock back, so it serializes on the
      // order row with refunds and other cancellations. FIRST statement, then
      // the re-read below sees the committed state.
      await this.orderRepo.lockOrder(orderId, tx);
      const order = await this.orderRepo.findById(orderId, tx);
      if (!order || !cancelTokensMatch(order.cancelToken, cancelToken)) {
        throw new NotFoundException('order.order_not_found');
      }
      const from = order.status as OrderStatus;
      if (!allowedNext(from, 'customer').includes('cancelled')) {
        throw new BadRequestException('order.cancel_not_allowed');
      }
      // A customer may cancel from `confirmed`, where stock was already taken;
      // the credit and the cancellation commit or roll back together.
      const credited = await this.returnOutstandingDebits(
        idStr(order.userId),
        order,
        'ORDER_CANCEL',
        tx,
      );
      const changed = await this.orderRepo.applyStatusChange(
        order.id,
        idStr(order.userId),
        {
          status: 'cancelled',
          from,
          history: {
            from,
            to: 'cancelled',
            at: new Date(),
            by: 'customer',
            note: reason?.trim() ?? '',
          },
          cancelReason: reason?.trim() ?? '',
          ...(credited ? { clearDebits: true } : {}),
        },
        tx,
      );
      if (!changed) {
        throw new BadRequestException('order.invalid_status_transition');
      }
      // #197: the reservation is given back only after the cancellation's
      // status write matched; `cancelled` is terminal, so this runs once.
      await this.releaseOrderDiscount(tx, order.discountCodeId);
      return changed;
    });
    await this.invalidateOrderCaches(idStr(updated.userId));
    // #223: the customer's cancellation is committed; the owner hears about it.
    this.notifyOrderStatusChanged(idStr(updated.userId), updated);
    return this.toTrackResponse(updated);
  }

  async trackPublicOrder(
    orderId: string,
    token: string,
  ): Promise<OrderResponse> {
    // Same oracle fix as cancelPublicOrder (#75): unknown id and wrong token
    // share one 404 answer.
    const order = await this.orderRepo.findById(orderId);
    if (!order || !cancelTokensMatch(order.cancelToken, token)) {
      throw new NotFoundException('order.order_not_found');
    }
    return this.toTrackResponse(order);
  }

  // ------------------------------------------------------------ owner flows

  async listOrders(userId: string, query: ListOrdersDto, employeeId?: string) {
    await this.planLimits.assertFeatureAllowed(userId, 'orders');
    const skip = (query.pageNumber - 1) * query.pageSize;
    // Employee callers are pinned to their assigned registers. `[]` is a real
    // scope that matches nothing; it is never omitted into "all orders".
    const cashRegisterIds = employeeId
      ? await this.employeeRegisterIds(employeeId)
      : undefined;
    const { orders, total } = await this.orderRepo.findByUser(userId, {
      status: query.status,
      type: query.type,
      search: query.search,
      cashRegisterId: query.cashRegisterId,
      cashRegisterIds,
      employeeId: query.employeeId,
      paymentMethod: query.paymentMethod,
      dateFrom: query.from,
      dateTo: query.to,
      skip,
      limit: query.pageSize,
    });
    return { items: orders.map((o) => this.toOwnerResponse(o)), total };
  }

  async adminListOrders(query: ListAdminOrdersDto) {
    const skip = (query.pageNumber - 1) * query.pageSize;
    const { orders, total } = await this.orderRepo.findAll({
      status: query.status,
      type: query.type,
      search: query.search,
      userId: query.userId ?? query.ownerId ?? query.restaurantId,
      dateFrom: query.from ?? query.dateFrom ?? query.startDate,
      dateTo: query.to ?? query.dateTo ?? query.endDate,
      skip,
      limit: query.pageSize,
    });
    return { items: orders.map((o) => this.toOwnerResponse(o)), total };
  }

  async adminGetOrder(orderId: string): Promise<OrderResponse> {
    const order = await this.orderRepo.findById(orderId);
    if (!order) {
      throw new NotFoundException('order.order_not_found');
    }
    return this.toOwnerResponse(order);
  }

  /**
   * Owner token read (#131): returns the order's `cancelToken` so the owner
   * can hand it to the customer for the public track/cancel calls. Scoping
   * is by ownership — a foreign id reads as absent (404, never 403). The
   * token itself is never logged.
   */
  async getOwnerToken(
    ownerId: string,
    orderId: string,
    employeeId?: string,
  ): Promise<{ cancelToken: string }> {
    await this.planLimits.assertFeatureAllowed(ownerId, 'orders');
    const order = await this.requireOwnedOrder(ownerId, orderId);
    if (employeeId) {
      this.assertEmployeeRegisterAccess(
        order,
        await this.employeeRegisterIds(employeeId),
      );
    }
    return { cancelToken: String(order.cancelToken) };
  }

  async getOrderDetail(
    ownerId: string,
    orderId: string,
    employeeId?: string,
  ): Promise<OrderResponse> {
    await this.planLimits.assertFeatureAllowed(ownerId, 'orders');
    const order = await this.requireOwnedOrder(ownerId, orderId);
    if (employeeId) {
      this.assertEmployeeRegisterAccess(
        order,
        await this.employeeRegisterIds(employeeId),
      );
    }
    const response = this.toOwnerResponse(order);
    // #198: the refund view rides only on the single-order detail, never on a
    // list (that would be one aggregate per row). `refunded` is the ledger
    // sum and `refundable` caps at the same paid base a refund uses.
    const { refunded } = await this.orderRepo.listRefundTotals(order.id);
    const paid = await this.paidBaseFor(order);
    response.refunded = refunded;
    response.refundable = Math.max(0, paid - refunded);
    response.fullyRefunded =
      num(order.total) > 0 && refunded >= num(order.total);
    // #310: the tender ledger rides here too, and only here. `paidAmount` is
    // gross (refunds and debt settlements deliberately do not enter it), so
    // the receipt can show what was actually handed over.
    const tenders = await this.orderRepo.listTenders(order.id);
    const paidAmount = tenders.reduce(
      (sum, tender) => sum + num(tender.amount),
      0,
    );
    response.paidAmount = paidAmount;
    response.remaining = Math.max(0, num(order.total) - paidAmount);
    response.isPaid = paidAmount >= num(order.total);
    response.tenders = tenders.map((tender) => this.toTenderSummary(tender));
    return response;
  }

  async changeStatus(
    ownerId: string,
    orderId: string,
    to: string,
    note?: string,
    actorId?: string,
    cashRegisterId?: string,
    etaMinutes?: number,
    requestId?: string,
  ): Promise<OrderResponse> {
    await this.planLimits.assertFeatureAllowed(ownerId, 'orders');
    let txRef: Prisma.TransactionClient | undefined;
    const updated = await this.prisma.$transaction(async (tx) => {
      txRef = tx;
      // #198: a move to `cancelled` can give stock back, so it takes the
      // order row lock before reading, exactly like a refund and a public
      // cancellation. Other targets never touch stock and stay lock-free.
      if (to === 'cancelled') {
        await this.orderRepo.lockOrder(orderId, tx);
      }
      const order = await this.orderRepo.findOwnedById(ownerId, orderId, tx);
      if (!order) {
        throw new NotFoundException('order.order_not_found');
      }
      // Employee scope: a cashier only moves orders on the register they are
      // clocked into. No open shift means they are not operating a register,
      // and an order on another register is absent for them (404, not 403).
      if (actorId) {
        if (!cashRegisterId) {
          throw new BadRequestException('shift.no_open_shift');
        }
        if (order.cashRegisterId && order.cashRegisterId !== cashRegisterId) {
          throw new NotFoundException('order.order_not_found');
        }
      }
      const from = order.status as OrderStatus;
      const target = to as OrderStatus;
      if (!isValidTransition(from, target)) {
        throw new BadRequestException('order.invalid_status_transition');
      }
      let debits: StockDebitInput[] = [];
      let credited = false;
      if (from === 'pending' && target === 'confirmed') {
        await this.assertStockFeasible(ownerId, order.items);
        debits = await this.consumeOrderItems(ownerId, order.items, tx);
      }
      if (target === 'cancelled') {
        credited = await this.returnOutstandingDebits(
          ownerId,
          order,
          'ORDER_CANCEL',
          tx,
        );
      }
      const by = actorId || ownerId;
      // Status, history, stock debit/credit and the inventory movements share
      // this transaction: a failure at any point rolls the whole move back.
      const changed = await this.orderRepo.applyStatusChange(
        order.id,
        ownerId,
        {
          status: target,
          from,
          history: {
            from,
            to: target,
            at: new Date(),
            by,
            note: note?.trim() ?? '',
          },
          ...(target === 'cancelled'
            ? { cancelReason: note?.trim() ?? '' }
            : {}),
          ...(actorId && actorId !== ownerId
            ? {
                employeeId: actorId,
                ...(cashRegisterId ? { cashRegisterId } : {}),
              }
            : {}),
          // Prep estimate (#122): set when the restaurant sends one, left
          // alone otherwise.
          ...(etaMinutes !== undefined ? { etaMinutes } : {}),
          ...(debits.length > 0 ? { appendDebits: debits } : {}),
          ...(credited ? { clearDebits: true } : {}),
        },
        tx,
      );
      if (!changed) {
        throw new BadRequestException('order.invalid_status_transition');
      }
      // #322: a completed order credits its customer's loyalty points once.
      // The unique `earn:<orderId>` reference makes a replay a no-op, and the
      // plan gate inside is non-throwing, so completion never fails for it.
      if (target === 'completed') {
        await this.loyaltyService.earnForCompletedOrder(tx, order);
      }
      // #197: a cancellation releases the promo use; every other target keeps
      // it (a completed order keeps the use for good).
      if (target === 'cancelled') {
        await this.releaseOrderDiscount(tx, order.discountCodeId);
      }
      // #206: the status move and its audit row share the transaction, so a
      // rolled-back move writes no row and a failed row rolls the move back.
      // An employee is not a User row (the actor FK), so the owner is the
      // actor and the employee who made the move is kept in `details` — the
      // same rule #201 uses for settlements.
      const employeeId = actorId && actorId !== ownerId ? actorId : undefined;
      await this.auditService.record(
        {
          actorId: ownerId,
          ownerId,
          action:
            target === 'cancelled'
              ? 'order.order_cancelled'
              : 'order.status_changed',
          targetType: 'order',
          targetId: order.id,
          details: {
            orderId: order.id,
            from,
            to: target,
            ...(note?.trim() ? { note: note.trim() } : {}),
            ...(employeeId ? { employeeId } : {}),
            ...(employeeId && cashRegisterId ? { cashRegisterId } : {}),
          },
          ...(requestId ? { requestId } : {}),
        },
        tx,
      );
      return changed;
    });
    // The stock debit is committed only now: release the low-stock inbox
    // notices queued during it. A rolled-back move never reaches this line, so
    // no false «low stock» message survives it (#24).
    if (txRef) this.inventoryService.flushLowStockInbox(txRef);
    await this.invalidateOrderCaches(ownerId);
    // #223: the status move is committed; tell the owner's other devices.
    this.notifyOrderStatusChanged(ownerId, updated);
    // Order status lives in the order feed, never in the messages inbox: the
    // inbox carries mandatory system notices only (see MessageService).
    return this.toOwnerResponse(updated);
  }

  /**
   * The kitchen's only status move (#203): `preparing → ready`.
   *
   * Deliberately narrower than `changeStatus`: no target parameter, no
   * register scope (kitchen staff are not cashiers and need no open shift), no
   * stock, discount or payment side effects. It reuses the same primitives -
   * the status compare-and-set, the history row, the audit trail and the
   * post-commit ready push - so a retried request that finds the order already
   * ready is rejected before any push can be sent a second time.
   *
   * The order is tenant-scoped in the read: a foreign id is a 404, never 403.
   */
  async changeKitchenStatus(
    ownerId: string,
    orderId: string,
    note?: string,
    actorId?: string,
    requestId?: string,
  ): Promise<OrderResponse> {
    await this.planLimits.assertFeatureAllowed(ownerId, 'orders');
    const updated = await this.prisma.$transaction(async (tx) => {
      const order = await this.orderRepo.findOwnedById(ownerId, orderId, tx);
      if (!order) {
        throw new NotFoundException('order.order_not_found');
      }
      const from = order.status as OrderStatus;
      // The machine already says ready is only reachable from preparing;
      // anything else (a cancel, a payment move, a jump) is refused before
      // any write.
      if (!isValidTransition(from, 'ready')) {
        throw new BadRequestException('order.invalid_status_transition');
      }
      const trimmed = note?.trim() ?? '';
      const changed = await this.orderRepo.applyStatusChange(
        order.id,
        ownerId,
        {
          status: 'ready',
          from,
          history: {
            from,
            to: 'ready',
            at: new Date(),
            by: actorId || ownerId,
            note: trimmed,
          },
        },
        tx,
      );
      if (!changed) {
        // Lost the compare-and-set: another writer moved the order between
        // the read and the write. Nothing was persisted.
        throw new BadRequestException('order.invalid_status_transition');
      }
      // Same audit action as an owner move: the trail is the order's, and the
      // `kitchen` flag plus the employee id say who did it.
      await this.auditService.record(
        {
          actorId: ownerId,
          ownerId,
          action: 'order.status_changed',
          targetType: 'order',
          targetId: order.id,
          details: {
            orderId: order.id,
            from,
            to: 'ready',
            kitchen: true,
            ...(trimmed ? { note: trimmed } : {}),
            ...(actorId && actorId !== ownerId ? { employeeId: actorId } : {}),
          },
          ...(requestId ? { requestId } : {}),
        },
        tx,
      );
      return changed;
    });
    await this.invalidateOrderCaches(ownerId);
    // The move is committed: announce it exactly once. A rejected retry never
    // reaches this line, so the ready notification is never duplicated.
    this.notifyOrderStatusChanged(ownerId, updated);
    return this.toOwnerResponse(updated);
  }

  /**
   * #215: expires one stale pending order on behalf of the sweep.
   *
   * Safe under races and retries: the status write is a compare-and-set on
   * `pending`, so two runners (or a retry after a crash) can call this for the
   * same id and at most one moves the order. Stock is returned through the same
   * path a manual cancellation uses, *before* the status write so a failed
   * restock leaves the order pending instead of cancelled-with-lost-ingredients;
   * if the compare-and-set then loses, the throw rolls that credit back.
   *
   * The audit row shares the transaction: an expiry is never committed without
   * its trail. `by: 'system'` in the history and `source: 'automatic'` on the
   * row are what tell it apart from an owner cancellation. The inbox message is
   * the caller's (post-commit) concern.
   */
  async expirePendingOrder(
    ownerId: string,
    orderId: string,
    reason: string,
  ): Promise<OrderRow | null> {
    let expired: OrderRow | null = null;
    try {
      expired = await this.prisma.$transaction(async (tx) => {
        const order = await this.orderRepo.findOwnedById(ownerId, orderId, tx);
        // A confirmed (or already cancelled) order is never touched: the sweep
        // races the owner's confirmation and loses to it.
        if (!order || order.status !== 'pending') return null;
        const credited = await this.returnOutstandingDebits(
          ownerId,
          order,
          'ORDER_EXPIRE',
          tx,
        );
        const changed = await this.orderRepo.applyStatusChange(
          order.id,
          ownerId,
          {
            status: 'cancelled',
            from: 'pending',
            history: {
              from: 'pending',
              to: 'cancelled',
              at: new Date(),
              by: 'system',
              note: reason,
            },
            cancelReason: reason,
            ...(credited ? { clearDebits: true } : {}),
          },
          tx,
        );
        if (!changed) {
          // Another runner moved the order between the read and the CAS. The
          // throw rolls the credit above back; the caller sees a plain skip.
          throw new PendingExpiryRace();
        }
        // #197: a cancellation gives the promo use back, exactly as the manual
        // paths do; `cancelled` is terminal, so this runs once.
        await this.releaseOrderDiscount(tx, order.discountCodeId);
        await this.auditService.record(
          {
            // The automatic actor is the tenant itself (the actor FK points at
            // a User); `source`/`details` carry the fact that no human did it.
            actorId: ownerId,
            ownerId,
            action: 'order.order_cancelled',
            targetType: 'order',
            targetId: order.id,
            source: 'automatic',
            details: {
              orderId: order.id,
              from: 'pending',
              to: 'cancelled',
              automatic: true,
              reason: 'expired',
            },
          },
          tx,
        );
        return changed;
      });
    } catch (err) {
      if (err instanceof PendingExpiryRace) return null;
      throw err;
    }
    if (expired) await this.invalidateOrderCaches(ownerId);
    // #223: the automatic cancellation is committed; announce it once. The
    // compare-and-set above means a lost race returns null and never gets here.
    if (expired) this.notifyOrderStatusChanged(ownerId, expired);
    return expired;
  }

  async getSummary(userId: string): Promise<OrderSummaryResponse> {
    await this.planLimits.assertFeatureAllowed(userId, 'orders');
    return this.computeSummary(userId);
  }

  /**
   * The summary body without the plan gate.
   *
   * `getFeed` already gates once per poll and calls this directly, so a poll
   * pays for one plan check instead of two. The cache sits behind the gate on
   * purpose: a plan downgrade must take effect even while a warm payload
   * exists.
   */
  private async computeSummary(userId: string): Promise<OrderSummaryResponse> {
    const key = `order:summary:${userId}`;
    const cached = await this.readSummaryCache(key);
    if (cached) return cached;

    const { byStatus, today, active } =
      await this.orderRepo.countByStatus(userId);
    const counts: Record<string, number> = {
      pending: 0,
      confirmed: 0,
      preparing: 0,
      ready: 0,
      served: 0,
      completed: 0,
      cancelled: 0,
    };
    for (const row of byStatus) {
      if (row._id in counts) counts[row._id] = row.count;
    }
    const [revenue, topItems] = await Promise.all([
      this.orderRepo.revenueSummary(userId),
      this.orderRepo.topItems(userId, 5),
    ]);
    const summary = { byStatus: counts, today, active, revenue, topItems };
    await this.writeSummaryCache(key, summary);
    return summary;
  }

  /** Fail-open read: a cache outage degrades to the live aggregate. */
  private async readSummaryCache(
    key: string,
  ): Promise<OrderSummaryResponse | null> {
    if (!this.cache) return null;
    try {
      return (await this.cache.get<OrderSummaryResponse>(key)) ?? null;
    } catch {
      return null;
    }
  }

  private async writeSummaryCache(
    key: string,
    summary: OrderSummaryResponse,
  ): Promise<void> {
    if (!this.cache) return;
    try {
      await this.cache.set(key, summary, ORDER_SUMMARY_TTL_MS);
    } catch {
      // Best-effort: the response is already computed.
    }
  }

  /**
   * Delta read behind the owner's live board.
   *
   * `serverTime` is stamped BEFORE the read runs and is what the client sends
   * back as `since`. That ordering is the whole correctness argument: an order
   * written while this read is in flight is newer than the cursor, so the next
   * poll returns it, and inclusive `>=` on `updatedAt` means nothing is skipped
   * in the gap. A cursor taken after the read would silently swallow exactly
   * those orders.
   *
   * `summary` rides along with the delta so one poll can redraw the status
   * badges; it is the same aggregate `getSummary` serves, not a second
   * implementation of it.
   */
  async getFeed(
    userId: string,
    query: FeedOrdersDto,
    employeeId?: string,
  ): Promise<OrderFeedResponse> {
    // One gate per poll, before the delta read: a plan that lost `orders` must
    // not run a feed query. `computeSummary` skips the second check.
    await this.planLimits.assertFeatureAllowed(userId, 'orders');
    const serverTime = new Date();
    const since = query.since ? new Date(query.since) : undefined;
    const limit = query.feedLimit;
    // A continuation page: both halves of the pair, exactly as the previous
    // response handed them over. Half a pair is no cursor (the DTO rejects it
    // at the edge; a direct caller falls back to the first page).
    const cursor =
      query.cursorUpdatedAt && query.cursorId
        ? { updatedAt: new Date(query.cursorUpdatedAt), id: query.cursorId }
        : undefined;
    // Employee callers only ever see their own registers' rows in the delta.
    const cashRegisterIds = employeeId
      ? await this.employeeRegisterIds(employeeId)
      : undefined;
    const delta = this.orderRepo.findUpdatedSince(
      userId,
      since,
      limit,
      cashRegisterIds,
      cursor,
    );

    const [rows, summary] = await Promise.all([
      delta,
      this.computeSummary(userId),
    ]);

    // The repository reads one row past the page purely to answer "is there
    // more"; that row must not be served to the client, or the next poll would
    // receive it again.
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const updated = page.map((o) => this.toFeedResponse(o));
    // The cursor is built from the raw row, never from the serialized row: the
    // wire mapping renders an unreadable timestamp as `''`, and an empty
    // cursor is worse than none. Only the last SERVED row continues the walk.
    const last = hasMore ? page[page.length - 1] : undefined;

    return {
      serverTime: serverTime.toISOString(),
      hasChanges: updated.length > 0,
      updated,
      hasMore,
      nextCursorUpdatedAt: last ? last.updatedAt.toISOString() : null,
      nextCursorId: last ? last.id : null,
      summary,
    };
  }

  /**
   * Per-day sales series for the owner's dashboard.
   *
   * `points` always has exactly `days` entries, ascending and zero-filled, so
   * the chart never has to interpolate a day that simply had no orders.
   *
   * One repository read covers the window AND the equal-length window before
   * it; the split happens here, in memory. `previous` is what makes that worth
   * doing: a period-over-period delta costs no second query.
   *
   * Every boundary is a LOCAL midnight, the same construction `countByStatus`
   * uses. An order taken at 23:45 belongs to that day for the owner who took
   * it — a UTC bucket boundary silently moves it, and every late shift, into
   * the previous day.
   */
  async getTrend(
    userId: string,
    query: TrendOrdersDto,
  ): Promise<OrderTrendResponse> {
    await this.planLimits.assertFeatureAllowed(userId, 'orders');

    // The DTO owns the bound and the default; reading `trendDays` keeps the
    // meaning of an absent `days` defined in exactly one place.
    const days = query.trendDays;

    const today = new Date();
    // `days` buckets ending today, inclusive — so `from` is today minus
    // `days - 1`, never today minus `days`.
    const from = startOfLocalDay(today);
    from.setDate(from.getDate() - (days - 1));
    // Exclusive: tomorrow's local midnight closes today's bucket without the
    // read ever asking for a row that does not exist yet.
    const to = startOfLocalDay(today);
    to.setDate(to.getDate() + 1);

    // The comparison window is the `days` days immediately before `from`, so
    // the read opens at its first local midnight and spans both windows at
    // once: `days` + `days` buckets, ending today.
    const readFrom = startOfLocalDay(from);
    readFrom.setDate(readFrom.getDate() - days);

    const rows = await this.orderRepo.findTrendRows(userId, readFrom, to);

    // The buckets exist before the rows do: a day with no order is a zero, not
    // a hole in the series.
    const points: OrderTrendPoint[] = [];
    const buckets = new Map<string, OrderTrendPoint>();
    for (let offset = 0; offset < days; offset++) {
      const day = new Date(from.getTime());
      day.setDate(day.getDate() + offset);
      const point = { date: localDayKey(day), orders: 0, revenue: 0 };
      points.push(point);
      buckets.set(point.date, point);
    }

    const previous = { orders: 0, revenue: 0 };
    for (const row of rows) {
      const bucket = buckets.get(localDayKey(row.createdAt));
      if (bucket) {
        bucket.orders += 1;
        bucket.revenue += num(row.total);
        continue;
      }
      // Nothing in the read is newer than today's bucket — the upper bound is
      // an exclusive local midnight — so every row the window did not claim is
      // part of the comparison window.
      previous.orders += 1;
      previous.revenue += num(row.total);
    }

    // Summed over the buckets rather than aggregated again in PostgreSQL.
    const totals = { orders: 0, revenue: 0 };
    for (const point of points) {
      totals.orders += point.orders;
      totals.revenue += point.revenue;
    }

    return {
      days,
      from: localDayKey(from),
      to: localDayKey(today),
      points,
      totals,
      previous,
    };
  }

  // ---------------------------------------------------------------- helpers

  /**
   * The owner-scoped read: the tenant filter travels in the repository's
   * `where`, so a foreign order is absent instead of read-then-compared.
   */
  private async requireOwnedOrder(
    userId: string,
    orderId: string,
  ): Promise<OrderRow> {
    const order = await this.orderRepo.findOwnedById(userId, orderId);
    if (!order) {
      throw new NotFoundException('order.order_not_found');
    }
    return order;
  }

  /**
   * The money a refund may give back (#198): what the customer actually
   * handed over. A credit order's base is its ledger `paid` (0 without a
   * row), every other method is settled at creation and so uses the order
   * total. A refund never mutates the debt row.
   */
  private async paidBaseFor(
    order: { id: string; paymentMethod?: string | null; total: number },
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    if (order.paymentMethod === 'credit') {
      const debt = await this.orderRepo.findDebtByOrderId(order.id, tx);
      return debt ? num(debt.paid) : 0;
    }
    return num(order.total);
  }

  /**
   * #197: reserves one use of the applied promo inside the order transaction.
   *
   * The guard and the increment are the same statement, so the last use can be
   * claimed exactly once even when two submits passed the resolution read
   * together. A zero count means the use is gone: the throw rolls the order
   * transaction back, leaving neither an order nor an increment behind.
   */
  private async reserveOrderDiscount(
    tx: Prisma.TransactionClient,
    applied: AppliedOrderDiscount,
  ): Promise<void> {
    const reserved = await tx.discountCode.updateMany({
      where: {
        code: applied.code,
        isActive: true,
        applicableToOrders: true,
        ...(applied.maxUses !== null
          ? { usedCount: { lt: applied.maxUses } }
          : {}),
      },
      data: { usedCount: { increment: 1 } },
    });
    if (reserved.count === 0) {
      throw new BadRequestException('order.discount_used_up');
    }
  }

  /**
   * #197: gives back the use a cancelled order reserved.
   *
   * The caller only reaches this after the status compare-and-set matched, and
   * `cancelled` is terminal, so one order releases exactly once. `usedCount > 0`
   * keeps the counter at zero even against an unexpected repeat, a completed
   * order never calls this, and a deleted code row leaves `discountCodeId` null
   * (SetNull) so there is nothing to release.
   */
  private async releaseOrderDiscount(
    tx: Prisma.TransactionClient,
    discountCodeId: string | null | undefined,
  ): Promise<void> {
    if (!discountCodeId) return;
    await tx.discountCode.updateMany({
      where: { id: discountCodeId, usedCount: { gt: 0 } },
      data: { usedCount: { decrement: 1 } },
    });
  }

  /**
   * Non-mutating feasibility gate via recipe costing. Items without a recipe
   * carry no inventory control and are skipped; anything infeasible aborts
   * the whole operation. A line whose catalogue item was deleted has no
   * recipe to check either (`menuItemId` is SetNull by the schema), so it is
   * skipped too — otherwise `idStr(null)` would probe the recipe service
   * with an empty id and strand the order in `pending` forever (#14).
   */
  private async assertStockFeasible(
    ownerId: string,
    lines: FeasibleLine[],
  ): Promise<void> {
    for (const line of lines) {
      if (line.menuItemId == null) continue;
      const menuItemId = idStr(line.menuItemId);
      const qty = Number(line.qty) || 1;
      let cost: { lines?: { feasible: boolean }[] };
      try {
        cost = await this.recipeService.getRecipeCost(ownerId, menuItemId, qty);
      } catch (err) {
        if (err instanceof NotFoundException) {
          const owned = await this.itemRepo.findOwnedItemById(
            ownerId,
            menuItemId,
          );
          if (!owned) {
            throw new NotFoundException('order.item_not_found');
          }
          continue;
        }
        throw err;
      }
      const short = (cost.lines ?? []).some((l) => l.feasible === false);
      if (short) {
        throw new BadRequestException('order.insufficient_stock');
      }
    }
  }

  /**
   * Real FIFO deduction, reused from the inventory domain. Lines are consumed
   * one by one, so a failure halfway through would leave the earlier lines
   * deducted: the batch rows already taken are collected and credited back
   * before the error surfaces. Returns the deductions to record on the order.
   */
  private async consumeOrderItems(
    ownerId: string,
    lines: FeasibleLine[],
    tx?: Prisma.TransactionClient,
  ): Promise<StockDebitInput[]> {
    const debits: StockDebitInput[] = [];
    try {
      for (const line of lines) {
        // A deleted catalogue item has no recipe, hence nothing to deduct.
        // Keep it in sync with `assertStockFeasible`'s skip (#14).
        if (line.menuItemId == null) continue;
        const menuItemId = idStr(line.menuItemId);
        const quantity = Number(line.qty) || 1;
        try {
          const sale = await this.recipeService.consumeSale(
            ownerId,
            { menuItemId, quantity },
            tx,
          );
          debits.push(...debitsFromSale(sale));
        } catch (err) {
          if (err instanceof NotFoundException) {
            const owned = await this.itemRepo.findOwnedItemById(
              ownerId,
              menuItemId,
            );
            if (!owned) {
              throw new NotFoundException('order.item_not_found');
            }
            continue;
          }
          if (err instanceof BadRequestException) {
            throw new BadRequestException('order.insufficient_stock');
          }
          throw err;
        }
      }
    } catch (err) {
      // The order stays `pending` and the status write below is never reached,
      // so the deductions made by the earlier lines have to be undone here.
      //
      // Granularity: the credit is per batch, and `creditDebits` walks the
      // items in sequence, so a failure part-way leaves the already-credited
      // groups credited and the rest deducted. `consumeSale` likewise books one
      // row per ingredient with no enclosing transaction. Either way the
      // orphaned SALE_CONSUMPTION rows stay visible in the ledger and are
      // correctable with an ADJUSTMENT — nothing is silently lost.
      // Inside a transaction the rollback is the compensation; issuing a
      // second credit here would double-credit after the rollback.
      if (!tx) await this.compensateDebits(ownerId, debits);
      throw err;
    }
    return debits;
  }

  /**
   * Credits back everything this order still owes the inventory and reports
   * whether anything was credited (the status write then clears the record).
   * A no-op for an order that never consumed anything — which includes an order
   * whose lines all lacked a recipe, and a row written before the field
   * existed, both of which read as an empty debit list.
   */
  private async returnOutstandingDebits(
    ownerId: string,
    order: OrderRow,
    referenceType: string,
    tx?: Prisma.TransactionClient,
    errorKey = 'order.stock_restock_failed',
  ): Promise<boolean> {
    // A row without an item cannot be credited back; a row without a batch is
    // an oversell deficit and is restored to `currentStock` only. Everything
    // else must be reversible.
    const debits: StockDebitInput[] = [];
    for (const debit of order.stockDebit ?? []) {
      if (!debit.inventoryItemId) continue;
      debits.push({
        inventoryItemId: debit.inventoryItemId,
        batchId: debit.batchId,
        qtyBase: debit.qtyBase,
        unitCost: debit.unitCost,
        saleReferenceId: debit.saleReferenceId,
      });
    }
    if (debits.length === 0) return false;
    try {
      await this.creditDebits(ownerId, order.id, debits, referenceType, tx);
    } catch (err) {
      // Every cause (unreachable inventory, a batch that no longer belongs to
      // the item, a write failure) means the same thing to the caller: the
      // order must NOT be cancelled, because the ingredients would stay lost.
      // The original error rides along as `cause` so the cause is not lost.
      throw new BadRequestException(errorKey, {
        cause: err,
      });
    }
    return true;
  }

  /**
   * Best-effort rollback of a half-applied confirmation. Failures are
   * swallowed on purpose: the shortage is the actionable error and must not be
   * replaced by a rollback failure.
   */
  private async compensateDebits(
    ownerId: string,
    debits: StockDebitInput[],
  ): Promise<void> {
    if (debits.length === 0) return;
    try {
      await this.creditDebits(ownerId, '', debits, 'ORDER_CONFIRM_ROLLBACK');
    } catch {
      // Intentionally swallowed — see the note above.
    }
  }

  /**
   * Credits recorded debits back through the inventory domain;
   * `currentStock` is never written from here. Debits are grouped by inventory
   * item AND sale reference, so each call reverses exactly one `consumeSale`
   * line and every RETURN row points back at the SALE reference it undoes.
   * Grouping by item alone would mislabel a shared ingredient: the same
   * ingredient in two order lines has two distinct sales, and merging them
   * would file the second line's batches under the first line's reference.
   */
  private async creditDebits(
    ownerId: string,
    orderId: string,
    debits: StockDebitInput[],
    referenceType: string,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const groups = new Map<
      string,
      {
        inventoryItemId: string;
        saleReferenceId: string;
        debits: StockDebitInput[];
      }
    >();
    for (const d of debits) {
      const key = `${d.inventoryItemId}|${d.saleReferenceId}`;
      const group = groups.get(key) ?? {
        inventoryItemId: d.inventoryItemId,
        saleReferenceId: d.saleReferenceId,
        debits: [],
      };
      group.debits.push(d);
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      await this.inventoryService.returnAllocations(
        ownerId,
        {
          itemId: group.inventoryItemId,
          allocations: group.debits.map((d) => ({
            batchId: d.batchId,
            qtyBase: d.qtyBase,
            unitCost: d.unitCost,
          })),
          // `originalQty`/`originalUnit` are display-only ledger columns; the
          // inventory service falls back to the base-unit truth when they are
          // absent, which is what a reversal actually knows.
          referenceType,
          referenceId: group.saleReferenceId || orderId,
          notes: '',
          createdBy: ownerId,
        },
        tx,
      );
    }
  }

  private toResponse(
    order: OrderRow,
    includeToken: boolean,
  ): OrderResponse & { cancelToken?: string } {
    const items = (order.items ?? []).map((line) => ({
      menuItemId: idStr(line.menuItemId),
      nameSnapshot: str(line.nameSnapshot),
      unitPriceSnapshot: num(line.unitPriceSnapshot),
      qty: num(line.qty),
      lineTotal: num(line.lineTotal),
      // A line written before selections existed reads as an empty list — the
      // wire never carries null here.
      selectedOptions: (line.selectedOptions ?? []).map((selection) => ({
        groupName: str(selection.groupName),
        optionName: str(selection.optionName),
        priceDelta: num(selection.priceDelta),
      })),
    }));
    const history = (order.statusHistory ?? []).map((entry) => ({
      from: str(entry.from),
      to: str(entry.to),
      at: entry.at,
      by: str(entry.by),
      note: str(entry.note),
    }));
    const response: OrderResponse & { cancelToken?: string } = {
      id: idStr(order.id),
      userId: idStr(order.userId),
      menuId: idStr(order.menuId),
      orderNumber: str(order.orderNumber),
      type: str(order.type),
      table: str(order.table),
      customerName: str(order.customerName),
      customerPhone: str(order.customerPhone),
      lang: str(order.lang, 'fa'),
      items,
      subtotal: num(order.subtotal),
      discount: num(order.discount),
      // #309: always on the wire. A pre-migration row (or an old fixture)
      // reads as zero, the same receipt it always had.
      serviceCharge: num(order.serviceCharge),
      tax: num(order.tax),
      tip: num(order.tip),
      total: num(order.total),
      status: str(order.status, 'pending'),
      statusHistory: history,
      notes: str(order.notes),
      source: str(order.source, 'qr'),
      cancelReason: str(order.cancelReason),
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    };
    // Cashier binding (#143): echoed when present, absent on legacy orders.
    if (order.paymentMethod) response.paymentMethod = str(order.paymentMethod);
    if (order.employeeId) response.employeeId = idStr(order.employeeId);
    if (order.cashRegisterId) {
      response.cashRegisterId = idStr(order.cashRegisterId);
    }
    // #194: echoed only when the order was linked to a CRM customer.
    if (order.customerId) response.customerId = idStr(order.customerId);
    // #197: echoed only when a promo was applied; a legacy order (null) keeps
    // the field off the wire entirely.
    if (order.discountCode) response.discountCode = str(order.discountCode);
    // Prep estimate (#122): echoed when the restaurant set one, absent
    // otherwise — including on legacy orders written before this field.
    if (order.etaMinutes !== null && order.etaMinutes !== undefined) {
      response.etaMinutes = num(order.etaMinutes);
    }
    if (includeToken) {
      response.cancelToken = str(order.cancelToken);
    }
    return response;
  }

  private toOwnerResponse(order: OrderRow): OrderResponse {
    return this.toResponse(order, false);
  }

  /**
   * The refund wire shape: the ledger row plus the base it was capped
   * against. `refundedTotal` is echoed from the row (a replay's snapshot),
   * while `refundable`/`fullyRefunded` read the order's current total, so a
   * replay after later refunds still tells the truth. `fullyRefunded` uses
   * the same test as the stock-reversal gate (the total is reached and
   * positive), so the flag never claims a free order was refunded.
   */
  private toRefundResponse(input: {
    refundId: string;
    orderId: string;
    orderNumber: string;
    amount: number;
    reason: string;
    /** The row's post-refund total, echoed verbatim. */
    refundedTotal: number;
    /** The order's refunded total now; drives refundable + fullyRefunded. */
    currentRefundedTotal: number;
    paid: number;
    total: number;
    stockReversed: boolean;
    createdAt: unknown;
  }): OrderRefundResponse {
    const paid = num(input.paid);
    const current = num(input.currentRefundedTotal);
    return {
      refundId: input.refundId,
      orderId: input.orderId,
      orderNumber: input.orderNumber,
      amount: num(input.amount),
      reason: str(input.reason),
      refundedTotal: num(input.refundedTotal),
      paid,
      refundable: Math.max(0, paid - current),
      fullyRefunded: num(input.total) > 0 && current >= num(input.total),
      stockReversed: input.stockReversed === true,
      createdAt: input.createdAt,
    };
  }

  private toFeedResponse(order: OrderFeedRow): OrderFeedItemResponse {
    return {
      id: idStr(order.id),
      orderNumber: str(order.orderNumber),
      type: str(order.type),
      table: str(order.table),
      customerName: str(order.customerName),
      status: str(order.status, 'pending'),
      total: num(order.total),
      createdAt: iso(order.createdAt),
      updatedAt: iso(order.updatedAt),
    };
  }

  /**
   * The tender wire shape (#310): the ledger row plus the order's current
   * payment state. `remaining`/`isPaid` are derived from the gross sum, so a
   * replay after later tenders is not stale.
   */
  private toTenderResponse(input: {
    tender: OrderTenderRow;
    orderNumber: string;
    total: number;
    paidAmount: number;
    status: string;
  }): OrderTenderResponse {
    const total = num(input.total);
    const paidAmount = num(input.paidAmount);
    return {
      tender: {
        ...this.toTenderSummary(input.tender),
        orderId: idStr(input.tender.orderId),
      },
      orderNumber: input.orderNumber,
      total,
      paidAmount,
      remaining: Math.max(0, total - paidAmount),
      isPaid: paidAmount >= total,
      status: input.status,
    };
  }

  /** One receipt-breakdown row: the order is the context, so no order id. */
  private toTenderSummary(tender: OrderTenderRow): OrderTenderSummary {
    return {
      id: idStr(tender.id),
      method: str(tender.method),
      amount: num(tender.amount),
      paidAt: iso(tender.paidAt),
      ...(tender.gatewayRef ? { gatewayRef: str(tender.gatewayRef) } : {}),
    };
  }

  /**
   * Fire-and-forget owner notification for a freshly created order.
   *
   * Returns `void` on purpose: the public order flow answers the customer's
   * phone, and holding that response for a vendor round-trip (or failing it
   * when the vendor is down) would turn a placed order into an error the
   * customer then retries — which is what produces duplicate orders.
   *
   * Every failure lands in one warn: no phone on file, the owner record being
   * unreadable, the vendor rejecting the send. None of them is actionable by
   * the customer, and none may escape into the request.
   */
  private notifyOrderCreated(ownerId: string, order: OrderRow): void {
    this.sendOrderCreatedSms(ownerId, order)
      .then((result) => {
        if (!result.success) {
          this.logger.warn(
            `Order-created SMS failed for owner ${ownerId}: ${result.error?.code} ${result.error?.message}`,
          );
        }
      })
      .catch((err: unknown) => {
        this.logger.warn(
          `Order-created SMS threw for owner ${ownerId}: ${String(err)}`,
        );
      });

    this.pushService
      .notifyOrderCreated(ownerId, {
        id: idStr(order.id),
        orderNumber: str(order.orderNumber),
        customerName: str(order.customerName),
        total: num(order.total),
        type: str(order.type),
        table: str(order.table),
      })
      .catch((err: unknown) => {
        this.logger.warn(
          `Order-created push skipped for owner ${ownerId}: ${String(err)}`,
        );
      });
  }

  /**
   * Fire-and-forget status push for one committed transition (#223).
   *
   * Only called after the transaction resolved: a rolled-back move must never
   * announce a status it did not reach. The push service decides which
   * statuses are worth a notification and never throws, so this adds no
   * failure path to the request.
   */
  private notifyOrderStatusChanged(ownerId: string, order: OrderRow): void {
    this.pushService
      .notifyOrderStatusChanged(ownerId, {
        id: idStr(order.id),
        orderNumber: str(order.orderNumber),
        status: str(order.status),
      })
      .catch((err: unknown) => {
        this.logger.warn(
          `Order-status push skipped for owner ${ownerId}: ${String(err)}`,
        );
      });
  }

  /**
   * SMS branch — retries up to 3 attempts with exported delays.
   * The early return on empty phone is removed: an owner with no phone
   * still receives push. Empty phone here is a no-op (not retried).
   */
  private async sendOrderCreatedSms(
    ownerId: string,
    order: OrderRow,
  ): Promise<{ success: boolean; error?: { code: string; message: string } }> {
    const phone = await this.resolveOwnerPhone(ownerId);
    if (!phone) return { success: true };

    const payload = {
      orderNumber: str(order.orderNumber),
      customerName: str(order.customerName),
      total: num(order.total),
      orderType: str(order.type),
      table: str(order.table),
    };

    const idempotencyKey = idStr(order.id);

    for (
      let attempt = 0;
      attempt < OrderService.SMS_RETRY_DELAYS_MS.length + 1;
      attempt++
    ) {
      try {
        const result = await this.messaging.send({
          kind: 'transactional',
          channel: 'sms',
          address: { to: phone },
          payload,
          idempotencyKey,
          meta: { event: 'order_created', ownerId },
        });

        if (result.success) return result;

        // Failure — if this is the last attempt, return it
        if (attempt >= OrderService.SMS_RETRY_DELAYS_MS.length) {
          return result;
        }

        // Wait before retry
        await new Promise((r) =>
          setTimeout(r, OrderService.SMS_RETRY_DELAYS_MS[attempt]),
        );
      } catch (err) {
        if (attempt >= OrderService.SMS_RETRY_DELAYS_MS.length) {
          return {
            success: false,
            error: { code: 'sms_network_error', message: String(err) },
          };
        }
        await new Promise((r) =>
          setTimeout(r, OrderService.SMS_RETRY_DELAYS_MS[attempt]),
        );
      }
    }

    // Should never reach here (loop always returns)
    return {
      success: false,
      error: { code: 'sms_exhausted', message: 'SMS retries exhausted' },
    };
  }

  /**
   * The owner's own phone, never the customer's. A blank one is the normal
   * case for an owner who registered without a number, and an empty address
   * is worse than no message at all.
   */
  private async resolveOwnerPhone(ownerId: string): Promise<string> {
    const owner = await this.userService.findById(ownerId);
    const phone = owner?.phonenumber;
    return typeof phone === 'string' ? phone.trim() : '';
  }

  private toTrackResponse(order: OrderRow): OrderResponse {
    return this.toResponse(order, false);
  }

  private toCreateResponse(order: OrderRow): OrderCreateResponse {
    return this.toResponse(order, true) as OrderCreateResponse;
  }
}

/** Exported for spec to assert the retry schedule without fake timers. */
export const SMS_RETRY_DELAYS_MS = OrderService.SMS_RETRY_DELAYS_MS;
