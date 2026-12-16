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
import { PurchaseOrderService } from '../services/purchase-order.service';
import { CreatePurchaseOrderDto } from '../dto/create-purchase-order.dto';
import { UpdatePurchaseOrderDto } from '../dto/update-purchase-order.dto';
import { ListPurchaseOrdersDto } from '../dto/list-purchase-orders.dto';
import { PurchaseOrderIdParamDto } from '../dto/purchase-order-id.param.dto';
import {
  CancelPurchaseOrderDto,
  PurchaseOrderIdDto,
} from '../dto/purchase-order-action.dto';
import { ReceivePurchaseOrderDto } from '../dto/receive-purchase-order.dto';

/** Purchase orders and their deliveries (#204). */
@Controller('/purchase-order')
export class PurchaseOrderController {
  constructor(
    private readonly purchaseOrderService: PurchaseOrderService,
    private readonly results: ResponseFactory,
  ) {}

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('inventory:read')
  async listPurchaseOrders(
    @Query() query: ListPurchaseOrdersDto,
    @User() user: payloadType,
  ) {
    // The tenant is the owner, never the employee id: an employee token's
    // `userId` is its own row and would read an empty tenant.
    const ownerId = user.ownerId || user.userId;
    const { items, total } = await this.purchaseOrderService.list(
      ownerId,
      query,
    );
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
  async getPurchaseOrder(
    @Param() params: PurchaseOrderIdParamDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    return this.results.data(
      await this.purchaseOrderService.getById(ownerId, params.id),
    );
  }

  // Both throttling halves are required: the global ThrottlerSkipGuard is
  // inert, so @Throttle alone enforces nothing without ThrottlerGuard.
  @Post('/create')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('inventory:write')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async createPurchaseOrder(
    @Body() dto: CreatePurchaseOrderDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.purchaseOrderService.create(ownerId, dto);
    return this.results.message(data, 'inventory.purchase_order_created');
  }

  @Post('/update')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('inventory:write')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async updatePurchaseOrder(
    @Body() dto: UpdatePurchaseOrderDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.purchaseOrderService.update(ownerId, dto);
    return this.results.message(data, 'inventory.purchase_order_updated');
  }

  @Post('/approve')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('inventory:write')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async approvePurchaseOrder(
    @Body() dto: PurchaseOrderIdDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.purchaseOrderService.approve(ownerId, dto);
    return this.results.message(data, 'inventory.purchase_order_approved');
  }

  // Applies one delivery. A retried request with the same idempotency key
  // answers the first call's receipt and writes no second stock movement.
  @Post('/receive')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('inventory:write')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async receivePurchaseOrder(
    @Body() dto: ReceivePurchaseOrderDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.purchaseOrderService.receive(
      ownerId,
      dto,
      user.userId,
    );
    return this.results.message(data, 'inventory.purchase_order_received');
  }

  @Post('/cancel')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('inventory:write')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async cancelPurchaseOrder(
    @Body() dto: CancelPurchaseOrderDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.purchaseOrderService.cancel(ownerId, dto);
    return this.results.message(data, 'inventory.purchase_order_cancelled');
  }

  // Drafts only: an approved order is history and is cancelled, never deleted.
  @Delete('/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('inventory:write')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async deletePurchaseOrder(
    @Param() params: PurchaseOrderIdParamDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    await this.purchaseOrderService.remove(ownerId, params.id);
    return this.results.messageOnly('inventory.purchase_order_deleted');
  }
}
