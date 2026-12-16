import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  isForeignKeyViolation,
  isUniqueViolation,
} from '../../common/prisma/prisma-errors';
import { withWireId, withWireIds } from '../../common/utils/wire';
import type { WithWireId } from '../../common/utils/wire';
import { CreateStationDto } from '../dto/create-station.dto';
import { UpdateStationDto } from '../dto/update-station.dto';
import { ListStationsDto } from '../dto/list-stations.dto';
import { AssignItemStationDto } from '../dto/assign-item-station.dto';
import { StationRepository } from './station.repository';
import type { StationRow } from './station.repository';

/** One kitchen station on the wire (#203). */
export interface StationResponse {
  id: string;
  name: string;
  isActive: boolean;
  sortOrder: number;
  /** Menu items currently routed to this station. */
  itemCount: number;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Kitchen station orchestration (#203).
 *
 * Ownership is reported as absence, never `Forbidden`: every repository read
 * is tenant-scoped, so another business's station or item is indistinguishable
 * from a missing one and answers 404. There is no cross-row write here, so no
 * transaction is opened for a single guarded statement.
 */
@Injectable()
export class StationService {
  constructor(private readonly stationRepo: StationRepository) {}

  async create(
    ownerId: string,
    dto: CreateStationDto,
  ): Promise<WithWireId<StationResponse>> {
    // A name is the human handle of a station, so it is unique per business.
    if (await this.stationRepo.findOwnedByName(ownerId, dto.name)) {
      throw new ConflictException('kitchen.station_name_exists');
    }
    try {
      const row = await this.stationRepo.create({
        ownerId,
        name: dto.name,
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      });
      // A fresh station routes nothing yet.
      return withWireId(this.toResponse(row, 0));
    } catch (err) {
      // The pre-check is a read; a concurrent create can still win the unique
      // pair between it and the write. Same answer either way.
      if (isUniqueViolation(err)) {
        throw new ConflictException('kitchen.station_name_exists');
      }
      throw err;
    }
  }

  async list(ownerId: string, query: ListStationsDto) {
    const { stations, total } = await this.stationRepo.list(ownerId, {
      isActive: query.isActive,
      skip: (query.pageNumber - 1) * query.pageSize,
      limit: query.pageSize,
    });
    return {
      items: withWireIds(
        stations.map((row) => this.toResponse(row, row._count.items)),
      ),
      total,
    };
  }

  async getById(
    ownerId: string,
    id: string,
  ): Promise<WithWireId<StationResponse>> {
    const row = await this.stationRepo.findOwnedById(ownerId, id);
    if (!row) throw new NotFoundException('kitchen.station_not_found');
    return withWireId(this.toResponse(row, row._count.items));
  }

  async update(
    ownerId: string,
    dto: UpdateStationDto,
  ): Promise<WithWireId<StationResponse>> {
    const existing = await this.stationRepo.findOwnedById(ownerId, dto.id);
    if (!existing) throw new NotFoundException('kitchen.station_not_found');
    if (
      dto.name === undefined &&
      dto.isActive === undefined &&
      dto.sortOrder === undefined
    ) {
      throw new BadRequestException('kitchen.nothing_to_update');
    }
    if (dto.name !== undefined && dto.name !== existing.name) {
      const duplicate = await this.stationRepo.findOwnedByName(
        ownerId,
        dto.name,
      );
      if (duplicate && duplicate.id !== existing.id) {
        throw new ConflictException('kitchen.station_name_exists');
      }
    }
    try {
      const row = await this.stationRepo.update(ownerId, dto.id, {
        name: dto.name,
        isActive: dto.isActive,
        sortOrder: dto.sortOrder,
      });
      // Lost a race with a delete: nothing was written.
      if (!row) throw new NotFoundException('kitchen.station_not_found');
      return withWireId(this.toResponse(row, row._count.items));
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException('kitchen.station_name_exists');
      }
      throw err;
    }
  }

  async remove(ownerId: string, id: string): Promise<void> {
    const existing = await this.stationRepo.findOwnedById(ownerId, id);
    if (!existing) throw new NotFoundException('kitchen.station_not_found');
    // Items are not deleted with the station: the FK is SetNull and they
    // simply become unrouted.
    const deleted = await this.stationRepo.delete(ownerId, id);
    if (!deleted) throw new NotFoundException('kitchen.station_not_found');
  }

  /**
   * Routes one item to one station, or unroutes it (`stationId` null/omitted).
   *
   * Both ids are checked against the caller's tenant first: the station FK
   * alone would happily accept another business's station id. An item holds a
   * single station column, so a second assignment replaces the first.
   */
  async assignItem(
    ownerId: string,
    dto: AssignItemStationDto,
  ): Promise<{ itemId: string; stationId: string | null }> {
    const item = await this.stationRepo.findOwnedItem(ownerId, dto.itemId);
    if (!item) throw new NotFoundException('menu.item_not_found');
    const stationId = dto.stationId ?? null;
    if (stationId) {
      const station = await this.stationRepo.findOwnedById(ownerId, stationId);
      if (!station) throw new NotFoundException('kitchen.station_not_found');
    }
    let written: boolean;
    try {
      written = await this.stationRepo.assignItem(ownerId, item.id, stationId);
    } catch (err) {
      // The station was deleted between the ownership check above and this
      // write: the FK refuses it (P2003). Same 404 as a foreign station,
      // never a 500.
      if (isForeignKeyViolation(err)) {
        throw new NotFoundException('kitchen.station_not_found');
      }
      throw err;
    }
    if (!written) throw new NotFoundException('menu.item_not_found');
    return { itemId: item.id, stationId };
  }

  private toResponse(row: StationRow, itemCount: number): StationResponse {
    return {
      id: row.id,
      name: row.name,
      isActive: row.isActive,
      sortOrder: row.sortOrder,
      itemCount,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
