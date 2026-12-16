import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUniqueViolation } from '../../common/prisma/prisma-errors';
import { CreateSupplierDto } from '../dto/create-supplier.dto';
import { ListSuppliersDto } from '../dto/list-suppliers.dto';
import { UpdateSupplierDto } from '../dto/update-supplier.dto';
import { SupplierRepository, type SupplierRow } from './supplier.repository';

/** One supplier on the wire; the tenant key stays internal. */
export interface SupplierResponse {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Supplier directory of one tenant (#204).
 *
 * Ownership is reported as absence, never `Forbidden`: every read and write
 * is tenant-scoped in the repository, so another business's supplier id is
 * indistinguishable from a missing one and answers 404 with the same key.
 */
@Injectable()
export class SupplierService {
  constructor(private readonly supplierRepo: SupplierRepository) {}

  async create(ownerId: string, dto: CreateSupplierDto) {
    const name = dto.name.trim();
    if (await this.supplierRepo.findByName(ownerId, name)) {
      throw new ConflictException('inventory.supplier_name_exists');
    }
    try {
      const created = await this.supplierRepo.create({
        ownerId,
        name,
        phone: dto.phone ?? '',
        email: dto.email ?? '',
        address: dto.address ?? '',
        notes: dto.notes ?? '',
      });
      return this.toResponse(created);
    } catch (err) {
      // Lost a race with a concurrent create of the same name: the unique
      // index is the authority, and the loser still gets the 409 key.
      if (isUniqueViolation(err)) {
        throw new ConflictException('inventory.supplier_name_exists');
      }
      throw err;
    }
  }

  async list(ownerId: string, query: ListSuppliersDto) {
    const { items, total } = await this.supplierRepo.list(ownerId, {
      search: query.search,
      isActive: query.isActive,
      skip: (query.pageNumber - 1) * query.pageSize,
      limit: query.pageSize,
    });
    return { items: items.map((row) => this.toResponse(row)), total };
  }

  /** One owned supplier, or 404 (foreign ids report identically). */
  async getById(ownerId: string, id: string) {
    const row = await this.supplierRepo.findOwnedById(ownerId, id);
    if (!row) throw new NotFoundException('inventory.supplier_not_found');
    return this.toResponse(row);
  }

  async update(ownerId: string, dto: UpdateSupplierDto) {
    // Ownership first: a foreign id must read as absent before any
    // duplicate-name check can answer differently for it.
    const existing = await this.supplierRepo.findOwnedById(ownerId, dto.id);
    if (!existing) throw new NotFoundException('inventory.supplier_not_found');
    const hasChange =
      dto.name !== undefined ||
      dto.phone !== undefined ||
      dto.email !== undefined ||
      dto.address !== undefined ||
      dto.notes !== undefined ||
      dto.isActive !== undefined;
    if (!hasChange) {
      throw new BadRequestException('inventory.no_fields_submitted');
    }
    const name = dto.name !== undefined ? dto.name.trim() : undefined;
    if (
      name !== undefined &&
      (await this.supplierRepo.findByName(ownerId, name, existing.id))
    ) {
      throw new ConflictException('inventory.supplier_name_exists');
    }
    let updated: SupplierRow | null;
    try {
      updated = await this.supplierRepo.update(ownerId, dto.id, {
        name,
        phone: dto.phone,
        // `null` clears the stored address; `undefined` leaves it untouched.
        email: dto.email === null ? '' : dto.email,
        address: dto.address,
        notes: dto.notes,
        isActive: dto.isActive,
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException('inventory.supplier_name_exists');
      }
      throw err;
    }
    // Lost a race with a delete: the guarded update matched nothing.
    if (!updated) throw new NotFoundException('inventory.supplier_not_found');
    return this.toResponse(updated);
  }

  async remove(ownerId: string, id: string): Promise<void> {
    const existing = await this.supplierRepo.findOwnedById(ownerId, id);
    if (!existing) throw new NotFoundException('inventory.supplier_not_found');
    const deleted = await this.supplierRepo.delete(ownerId, id);
    // Lost a race with another delete: nothing was removed.
    if (!deleted) throw new NotFoundException('inventory.supplier_not_found');
  }

  private toResponse(row: SupplierRow): SupplierResponse {
    return {
      id: row.id,
      name: row.name,
      phone: row.phone,
      email: row.email,
      address: row.address,
      notes: row.notes,
      isActive: row.isActive,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
