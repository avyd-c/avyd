import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { isUniqueViolation } from '../../common/prisma/prisma-errors';
import { withWireId, withWireIds } from '../../common/utils/wire';
import { CreateCustomerDto } from '../dto/create-customer.dto';
import { ListCustomersDto } from '../dto/list-customers.dto';
import { UpdateCustomerDto } from '../dto/update-customer.dto';
import { CustomerRepository } from './customer.repository';
import { emptyCustomerStats } from './customer.repository';
import type {
  CustomerRow,
  CustomerStats,
  CustomerWithStats,
} from './customer.repository';

/**
 * One customer on the wire. Deliberately not the Prisma row: the tenant key
 * and the soft-delete marker are internal, and `_id` is added at the return
 * boundary so the shape matches the rest of the API.
 */
export interface CustomerResponse {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  notes: string;
  preferences: unknown;
  marketingOptOut: boolean;
  createdAt: Date;
  updatedAt: Date;
  /**
   * Aggregated one-glance numbers (orders, lifetime spend, open debt).
   * Present on the list and detail reads; write echoes carry zeros until the
   * next read, since a just-created customer has no history yet.
   */
  stats: CustomerStats;
}

/**
 * Customer (CRM) orchestration (#194).
 *
 * Ownership is reported as absence, never `Forbidden`: every repository read
 * is tenant-scoped, so another business's id is indistinguishable from a
 * missing one and answers 404 with the same key.
 */
@Injectable()
export class CustomerService {
  constructor(private readonly customerRepo: CustomerRepository) {}

  async create(userId: string, dto: CreateCustomerDto) {
    const existing = await this.customerRepo.findByPhone(userId, dto.phone);
    if (existing && !existing.deletedAt) {
      throw new ConflictException('customer.customer_exists');
    }
    try {
      // A soft-deleted row still owns [tenant, phone], so a recreate is a
      // restore of that row: inserting would collide with the unique pair.
      const row = existing
        ? await this.customerRepo.restore(userId, existing.id, {
            name: dto.name,
            ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
            ...(dto.email !== undefined ? { email: dto.email } : {}),
            ...(dto.marketingOptOut !== undefined
              ? { marketingOptOut: dto.marketingOptOut }
              : {}),
            ...(dto.preferences !== undefined
              ? { preferences: dto.preferences }
              : {}),
          })
        : await this.customerRepo.create({
            userId,
            name: dto.name,
            phone: dto.phone,
            notes: dto.notes ?? '',
            ...(dto.email !== undefined ? { email: dto.email } : {}),
            ...(dto.marketingOptOut !== undefined
              ? { marketingOptOut: dto.marketingOptOut }
              : {}),
            ...(dto.preferences !== undefined
              ? { preferences: dto.preferences }
              : {}),
          });
      if (!row) {
        throw new NotFoundException('customer.customer_not_found');
      }
      return withWireId(this.toResponse(row));
    } catch (err) {
      // The pre-check above is a read; a concurrent create can still win the
      // unique pair between it and the write. Same answer either way.
      if (isUniqueViolation(err)) {
        throw new ConflictException('customer.customer_exists');
      }
      throw err;
    }
  }

  async list(userId: string, query: ListCustomersDto) {
    const { items, total } = await this.customerRepo.list(userId, {
      search: query.search,
      hasDebt: query.hasDebt,
      archived: query.archived,
      skip: (query.pageNumber - 1) * query.pageSize,
      limit: query.pageSize,
    });
    return {
      items: withWireIds(items.map((row) => this.toResponse(row))),
      total,
    };
  }

  async getById(userId: string, id: string) {
    const row = await this.customerRepo.findOwnedById(userId, id);
    if (!row) {
      throw new NotFoundException('customer.customer_not_found');
    }
    // The profile read carries the same stats as the list row so the detail
    // page paints its cards from the one response, without extra requests.
    const [withStats] = await this.customerRepo.attachStats(userId, [row]);
    return withWireId(this.toResponse(withStats ?? row));
  }

  async update(userId: string, dto: UpdateCustomerDto) {
    try {
      const row = await this.customerRepo.update(userId, dto.id, {
        name: dto.name,
        phone: dto.phone,
        notes: dto.notes,
        email: dto.email,
        marketingOptOut: dto.marketingOptOut,
        preferences: dto.preferences,
      });
      if (!row) {
        throw new NotFoundException('customer.customer_not_found');
      }
      return withWireId(this.toResponse(row));
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException('customer.customer_exists');
      }
      throw err;
    }
  }

  async remove(userId: string, id: string): Promise<void> {
    // One guarded statement archives the row: its NOT EXISTS predicate
    // refuses the delete while an open debt (linked by id, on a
    // non-cancelled order) exists, so archiving can never race a credit
    // order that creates a debt between a probe and the delete.
    const deleted = await this.customerRepo.softDelete(userId, id);
    if (deleted) {
      return;
    }
    // No row matched. A live owned row here means the open-debt predicate
    // was the blocker — the customer stays visible until settled (409);
    // anything else (gone, foreign, already archived) is the usual 404.
    const existing = await this.customerRepo.findOwnedById(userId, id);
    if (existing) {
      throw new ConflictException('customer.customer_has_open_debt');
    }
    throw new NotFoundException('customer.customer_not_found');
  }

  /**
   * The tenant's live customer for an explicit id, or 404. Used by order
   * creation when the caller names a customer directly.
   */
  async requireOwned(
    userId: string,
    id: string,
    tx?: Prisma.TransactionClient,
  ): Promise<CustomerRow> {
    const row = await this.customerRepo.findOwnedById(userId, id, tx);
    if (!row) {
      throw new NotFoundException('customer.customer_not_found');
    }
    return row;
  }

  /**
   * Resolves a phone to exactly one customer id inside one tenant, creating
   * (or restoring) the row when needed.
   *
   * `[userId, phone]` is the lookup key, so another business's customer with
   * the same phone is never returned or merged into. The upsert is atomic, so
   * two concurrent orders cannot mint two rows for one phone.
   */
  async resolveOrCreateByPhone(
    userId: string,
    phone: string,
    name: string,
    tx?: Prisma.TransactionClient,
  ): Promise<string> {
    const existing = await this.customerRepo.findByPhone(userId, phone, tx);
    if (existing && !existing.deletedAt) return existing.id;
    const row = await this.customerRepo.upsertByPhone(
      { userId, phone, name: name || phone },
      tx,
    );
    return row.id;
  }

  /** Links the tenant's unlinked debt rows of one phone to the customer. */
  async linkDebtsByPhone(
    userId: string,
    phone: string,
    customerId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<number> {
    return this.customerRepo.linkDebtsByPhone(userId, phone, customerId, tx);
  }

  private toResponse(row: CustomerRow | CustomerWithStats): CustomerResponse {
    const stats = (row as CustomerWithStats).stats ?? emptyCustomerStats();
    return {
      id: row.id,
      name: row.name,
      phone: row.phone,
      email: row.email,
      notes: row.notes,
      preferences: row.preferences,
      marketingOptOut: row.marketingOptOut,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      stats,
    };
  }
}
