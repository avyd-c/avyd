import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { CapabilitiesGuard } from '../../auth/guards/capabilities.guard';
import { RequireCapabilities } from '../../auth/decorators/capabilities.decorator';
import { User } from '../../common/decorators/User';
import { payloadType } from '../../auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from '../../common/response/response.factory';
import { SupplierService } from '../services/supplier.service';
import { CreateSupplierDto } from '../dto/create-supplier.dto';
import { UpdateSupplierDto } from '../dto/update-supplier.dto';
import { ListSuppliersDto } from '../dto/list-suppliers.dto';
import { SupplierIdParamDto } from '../dto/supplier-id.param.dto';

/** Supplier directory of the tenant (#204). */
@Controller('/supplier')
export class SupplierController {
  constructor(
    private readonly supplierService: SupplierService,
    private readonly results: ResponseFactory,
  ) {}

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('inventory:read')
  async listSuppliers(
    @Query() query: ListSuppliersDto,
    @User() user: payloadType,
  ) {
    // The tenant is the owner, never the employee id: an employee token's
    // `userId` is its own row and would read an empty tenant.
    const ownerId = user.ownerId || user.userId;
    const { items, total } = await this.supplierService.list(ownerId, query);
    return this.results.paginated(
      items,
      query.pageNumber,
      query.pageSize,
      total,
    );
  }

  @Get('/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('inventory:read')
  async getSupplier(
    @Param() params: SupplierIdParamDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    return this.results.data(
      await this.supplierService.getById(ownerId, params.id),
    );
  }

  // Both throttling halves are required: the global ThrottlerSkipGuard is
  // inert, so @Throttle alone enforces nothing without ThrottlerGuard.
  @Post('/create')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('inventory:write')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async createSupplier(
    @Body() dto: CreateSupplierDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.supplierService.create(ownerId, dto);
    return this.results.message(data, 'inventory.supplier_created');
  }

  @Post('/update')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('inventory:write')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async updateSupplier(
    @Body() dto: UpdateSupplierDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.supplierService.update(ownerId, dto);
    return this.results.message(data, 'inventory.supplier_updated');
  }

  @Delete('/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('inventory:write')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async deleteSupplier(
    @Param() params: SupplierIdParamDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    await this.supplierService.remove(ownerId, params.id);
    return this.results.messageOnly('inventory.supplier_deleted');
  }
}
