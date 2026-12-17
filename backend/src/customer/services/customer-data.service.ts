import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../audit/services/audit.service';
import {
  ERASED_PHONE_PREFIX,
  EraseCustomerDataDto,
} from '../dto/erase-customer-data.dto';
import {
  RETENTION_CATEGORIES,
  type RetentionCategory,
  UpdateRetentionPoliciesDto,
} from '../dto/retention-policy.dto';
import {
  CustomerDataRepository,
  type RetentionPolicyRow,
} from './customer-data.repository';
import { buildCustomerCsv } from './customer-csv';

/** One retention category as the wire shows it. */
export interface RetentionPolicyView {
  category: RetentionCategory;
  retentionDays: number;
  updatedAt: string | null;
}

/** What an erasure reports back. */
export interface EraseCustomerDataResult {
  customerId: string;
  erasedAt: string | null;
  alreadyErased: boolean;
  anonymized: { customers: number; orders: number; debts: number };
  retainedFinancial: {
    orders: number;
    customerDebts: number;
    orderItems: number;
  };
  auditLogId: string | null;
}

/**
 * Customer data lifecycle (#229): retention windows, the tenant export and
 * the personal-data erasure.
 *
 * The tenant is always the caller's resolved owner id; nothing here reads a
 * body or query for it. Ownership is reported as absence (404), never 403.
 */
@Injectable()
export class CustomerDataService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly customerDataRepo: CustomerDataRepository,
    private readonly auditService: AuditService,
  ) {}

  // ── Retention ──────────────────────────────────────────────────────────

  /**
   * Both categories, always, in catalogue order. A category with no stored
   * row reads as `0`/`null` (keep forever), never as an omission the client
   * has to interpret.
   */
  async getRetention(
    userId: string,
  ): Promise<{ policies: RetentionPolicyView[] }> {
    const rows = await this.customerDataRepo.findRetentionPolicies(userId);
    return { policies: this.retentionView(rows) };
  }

  /**
   * Saves the sent categories in one transaction and audits the change with
   * it. Categories not sent keep their stored value; a duplicate category is
   * rejected before any write.
   */
  async updateRetention(
    userId: string,
    actorId: string,
    dto: UpdateRetentionPoliciesDto,
  ): Promise<{ policies: RetentionPolicyView[] }> {
    const seen = new Set<string>();
    for (const policy of dto.policies) {
      if (seen.has(policy.category)) {
        throw new BadRequestException('customer.retention_category_duplicate');
      }
      seen.add(policy.category);
    }

    const policies = await this.prisma.$transaction(async (tx) => {
      const before = await this.customerDataRepo.findRetentionPolicies(
        userId,
        tx,
      );
      const from = new Map(
        before.map((row) => [row.category, row.retentionDays]),
      );
      for (const policy of dto.policies) {
        await this.customerDataRepo.upsertRetentionPolicy(
          userId,
          policy.category,
          policy.retentionDays,
          tx,
        );
      }
      const after = await this.customerDataRepo.findRetentionPolicies(
        userId,
        tx,
      );
      await this.auditService.record(
        {
          actorId,
          ownerId: userId,
          action: 'customer.retention_updated',
          targetType: 'user',
          targetId: userId,
          details: {
            policies: dto.policies.map((policy) => ({
              category: policy.category,
              from: from.get(policy.category) ?? 0,
              to: policy.retentionDays,
            })),
          },
        },
        tx,
      );
      return this.retentionView(after);
    });
    return { policies };
  }

  // ── Export ─────────────────────────────────────────────────────────────

  /**
   * The complete structured export: every customer, order (with item
   * snapshots) and debt of one tenant. Ordered oldest first with the id as a
   * tie-breaker, so two exports of unchanged data are byte-identical apart
   * from `generatedAt`.
   */
  async exportJson(userId: string) {
    const [customers, orders, debts] = await Promise.all([
      this.customerDataRepo.findExportCustomers(userId),
      this.customerDataRepo.findExportOrders(userId),
      this.customerDataRepo.findExportDebts(userId),
    ]);
    return {
      generatedAt: new Date().toISOString(),
      counts: {
        customers: customers.length,
        orders: orders.length,
        debts: debts.length,
      },
      customers: customers.map((row) => ({
        id: row.id,
        name: row.name,
        phone: row.phone,
        email: row.email,
        notes: row.notes,
        preferences: row.preferences,
        marketingOptOut: row.marketingOptOut,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      })),
      orders: orders.map((row) => ({
        id: row.id,
        orderNumber: row.orderNumber,
        status: row.status,
        type: row.type,
        table: row.table,
        customerId: row.customerId,
        customerName: row.customerName,
        customerPhone: row.customerPhone,
        notes: row.notes,
        subtotal: row.subtotal,
        discount: row.discount,
        total: row.total,
        paymentMethod: row.paymentMethod,
        createdAt: row.createdAt.toISOString(),
        items: row.items.map((item) => ({
          nameSnapshot: item.nameSnapshot,
          unitPriceSnapshot: item.unitPriceSnapshot,
          qty: item.qty,
          lineTotal: item.lineTotal,
        })),
      })),
      debts: debts.map((row) => ({
        id: row.id,
        orderId: row.orderId,
        orderNumber: row.order.orderNumber,
        customerId: row.customerId,
        customerPhone: row.customerPhone,
        total: row.total,
        paid: row.paid,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  /** The flat one-row-per-order projection, BOM and header included. */
  async exportCsv(userId: string): Promise<string> {
    const [customers, orders, debts] = await Promise.all([
      this.customerDataRepo.findExportCustomers(userId),
      this.customerDataRepo.findExportOrders(userId),
      this.customerDataRepo.findExportDebts(userId),
    ]);
    return buildCustomerCsv({
      customers: customers.map((row) => ({
        id: row.id,
        name: row.name,
        phone: row.phone,
        notes: row.notes,
        createdAt: row.createdAt,
      })),
      orders: orders.map((row) => ({
        id: row.id,
        customerId: row.customerId,
        orderNumber: row.orderNumber,
        status: row.status,
        createdAt: row.createdAt,
        total: row.total,
      })),
      debts: debts.map((row) => ({
        orderId: row.orderId,
        total: row.total,
        paid: row.paid,
      })),
    });
  }

  // ── Erasure ────────────────────────────────────────────────────────────

  /**
   * Irreversibly overwrites one customer's personal columns and tombstones
   * the same data on their orders and debts, in one transaction with its
   * audit row: a failed audit rolls every write back.
   *
   * The financial rows are never deleted. A repeated call is answered from
   * the phone tombstone and writes nothing, so a retried request cannot
   * double-audit.
   */
  async erase(
    userId: string,
    actorId: string,
    dto: EraseCustomerDataDto,
  ): Promise<EraseCustomerDataResult> {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.customerDataRepo.findCustomerForErasure(
        userId,
        dto.customerId,
        tx,
      );
      if (!row) {
        throw new NotFoundException('customer.customer_not_found');
      }

      if (row.phone.startsWith(ERASED_PHONE_PREFIX)) {
        // Replay: the row was already erased. No second audit row.
        return this.replayResult(tx, userId, row);
      }

      const erasedAt = new Date();
      // Counted before the writes: the phone half of the match is cleared by
      // the anonymizing updates below.
      const retainedFinancial =
        await this.customerDataRepo.countRetainedFinancial(
          tx,
          userId,
          row.id,
          row.phone,
        );
      const customers = await this.customerDataRepo.anonymizeCustomer(
        userId,
        row.id,
        erasedAt,
        tx,
      );
      if (customers !== 1) {
        // A concurrent erase can win between the read and the write. Re-read:
        // an erased row is answered as its replay (no second audit), anything
        // else keeps the same 404 and the transaction rolls back.
        const current = await this.customerDataRepo.findCustomerForErasure(
          userId,
          row.id,
          tx,
        );
        if (!current || !current.phone.startsWith(ERASED_PHONE_PREFIX)) {
          throw new NotFoundException('customer.customer_not_found');
        }
        return this.replayResult(tx, userId, current);
      }
      const orders = await this.customerDataRepo.anonymizeOrdersOfCustomer(
        userId,
        row.id,
        row.phone,
        tx,
      );
      const debts = await this.customerDataRepo.anonymizeDebtsOfCustomer(
        userId,
        row.id,
        row.phone,
        tx,
      );
      // #209: the campaign dispatch log carries the customer's phone/email as
      // its recipient; the soft delete never fires the SetNull FK, so it is
      // tombstoned here, inside the same transaction as the rest of the erase.
      await this.customerDataRepo.anonymizeDispatchesOfCustomer(
        userId,
        row.id,
        tx,
      );
      const anonymized = { customers, orders, debts };
      const audit = await this.auditService.record(
        {
          actorId,
          ownerId: userId,
          action: 'customer.data_erased',
          targetType: 'customer',
          targetId: row.id,
          source: 'manual',
          details: {
            anonymized,
            retainedFinancial,
            ...(dto.reason ? { reason: dto.reason } : {}),
          },
        },
        tx,
      );
      return {
        customerId: row.id,
        erasedAt: erasedAt.toISOString(),
        alreadyErased: false,
        anonymized,
        retainedFinancial,
        auditLogId: audit.id,
      };
    });
  }

  /**
   * The answer to an erase that has nothing left to write: the row is already
   * tombstoned, so report the stored instant and live counts, with no audit id.
   */
  private async replayResult(
    tx: Prisma.TransactionClient,
    userId: string,
    row: { id: string; phone: string; deletedAt: Date | null },
  ): Promise<EraseCustomerDataResult> {
    const retainedFinancial =
      await this.customerDataRepo.countRetainedFinancial(
        tx,
        userId,
        row.id,
        row.phone,
      );
    return {
      customerId: row.id,
      erasedAt: row.deletedAt ? row.deletedAt.toISOString() : null,
      alreadyErased: true,
      anonymized: { customers: 0, orders: 0, debts: 0 },
      retainedFinancial,
      auditLogId: null,
    };
  }

  /** Stored rows merged over the catalogue: every category, always. */
  private retentionView(rows: RetentionPolicyRow[]): RetentionPolicyView[] {
    const byCategory = new Map(rows.map((row) => [row.category, row]));
    return RETENTION_CATEGORIES.map((category) => {
      const row = byCategory.get(category);
      return {
        category,
        retentionDays: row?.retentionDays ?? 0,
        updatedAt: row ? row.updatedAt.toISOString() : null,
      };
    });
  }
}
