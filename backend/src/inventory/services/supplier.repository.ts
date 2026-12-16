import { Injectable } from '@nestjs/common';
import type { Prisma, Supplier } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { toUuidOrNull } from '../../common/utils/uuid';

/** One supplier row exactly as PostgreSQL stores it. */
export type SupplierRow = Supplier;

/** What a create writes. `ownerId` is the tenant and is always explicit. */
export interface SupplierCreateInput {
  ownerId: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
}

/** What an update may change; absent fields stay untouched. */
export interface SupplierUpdateInput {
  name?: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  isActive?: boolean;
}

/** One page's filter; every narrowing is tenant-scoped by `list`. */
export interface SupplierListOptions {
  search?: string;
  isActive?: boolean;
  skip: number;
  limit: number;
}

/** Maps the writable fields once, so update and any future path agree. */
function updateData(
  input: SupplierUpdateInput,
): Prisma.SupplierUpdateManyMutationInput {
  return {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.phone !== undefined ? { phone: input.phone } : {}),
    ...(input.email !== undefined ? { email: input.email } : {}),
    ...(input.address !== undefined ? { address: input.address } : {}),
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
    ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
  };
}

/**
 * All Prisma access for the Supplier aggregate (#204).
 *
 * Every read and write puts `ownerId` (the tenant) in the `where`, so a
 * foreign row comes back as `null`/no rows and the service reports it as 404.
 * No HTTP exceptions are thrown here.
 */
@Injectable()
export class SupplierRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: SupplierCreateInput): Promise<SupplierRow> {
    return this.prisma.supplier.create({
      data: {
        ownerId: input.ownerId,
        name: input.name,
        phone: input.phone,
        email: input.email,
        address: input.address,
        notes: input.notes,
      },
    });
  }

  /**
   * One supplier of this tenant, or null. A malformed id is absent rather
   * than a PostgreSQL `22P02`.
   */
  async findOwnedById(
    ownerId: string,
    id: string,
  ): Promise<SupplierRow | null> {
    const uid = toUuidOrNull(ownerId);
    const sid = toUuidOrNull(id);
    if (!uid || !sid) return null;
    return this.prisma.supplier.findFirst({ where: { id: sid, ownerId: uid } });
  }

  /** The tenant's supplier with this exact name, or null (uniqueness probe). */
  async findByName(
    ownerId: string,
    name: string,
    excludeId?: string,
  ): Promise<SupplierRow | null> {
    const uid = toUuidOrNull(ownerId);
    if (!uid) return null;
    const excluded = toUuidOrNull(excludeId);
    return this.prisma.supplier.findFirst({
      where: {
        ownerId: uid,
        name,
        ...(excluded ? { id: { not: excluded } } : {}),
      },
    });
  }

  /**
   * Updates one supplier of this tenant. `updateMany` keeps the ownership
   * guard in the same statement as the write; a foreign or unknown id matches
   * nothing and returns null.
   */
  async update(
    ownerId: string,
    id: string,
    input: SupplierUpdateInput,
  ): Promise<SupplierRow | null> {
    const uid = toUuidOrNull(ownerId);
    const sid = toUuidOrNull(id);
    if (!uid || !sid) return null;
    const { count } = await this.prisma.supplier.updateMany({
      where: { id: sid, ownerId: uid },
      data: updateData(input),
    });
    if (count === 0) return null;
    return this.prisma.supplier.findFirst({ where: { id: sid, ownerId: uid } });
  }

  /** Hard delete scoped to the tenant; false when the id was foreign or gone. */
  async delete(ownerId: string, id: string): Promise<boolean> {
    const uid = toUuidOrNull(ownerId);
    const sid = toUuidOrNull(id);
    if (!uid || !sid) return false;
    const { count } = await this.prisma.supplier.deleteMany({
      where: { id: sid, ownerId: uid },
    });
    return count > 0;
  }

  /** One bounded page of the tenant's suppliers, newest first, plus the count. */
  async list(
    ownerId: string,
    opts: SupplierListOptions,
  ): Promise<{ items: SupplierRow[]; total: number }> {
    const uid = toUuidOrNull(ownerId);
    if (!uid) return { items: [], total: 0 };

    const where: Prisma.SupplierWhereInput = { ownerId: uid };
    if (opts.isActive !== undefined) where.isActive = opts.isActive;
    const search = opts.search?.trim();
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { phone: { contains: search } },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.supplier.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: opts.skip,
        take: opts.limit,
      }),
      this.prisma.supplier.count({ where }),
    ]);
    return { items, total };
  }
}
