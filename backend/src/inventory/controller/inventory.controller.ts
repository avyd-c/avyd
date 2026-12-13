import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { CapabilitiesGuard } from 'src/auth/guards/capabilities.guard';
import { RequireCapabilities } from 'src/auth/decorators/capabilities.decorator';
import { Roles } from 'src/auth/decorators/roles.decorator';
import { User } from 'src/common/decorators/User';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from 'src/common/response/response.factory';
import { InventoryService } from '../services/inventory.service';
import { CreateInventoryItemDto } from '../dto/create-inventory-item.dto';
import { UpdateInventoryItemDto } from '../dto/update-inventory-item.dto';
import { StockInDto } from '../dto/stock-in.dto';
import { ConsumeStockDto } from '../dto/consume-stock.dto';
import { AdjustStockDto } from '../dto/adjust-stock.dto';
import { ImportInventoryDto } from '../dto/import-inventory.dto';
import { CreateProposalDto } from '../dto/create-proposal.dto';
import { DecideProposalDto } from '../dto/decide-proposal.dto';
import {
  ExpiringQueryDto,
  ListItemsQueryDto,
  ListProposalsQueryDto,
  ListTransactionsQueryDto,
} from '../dto/inventory-query.dto';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';

@Controller('/inventory')
export class InventoryController {
  constructor(
    private readonly inventoryService: InventoryService,
    private readonly results: ResponseFactory,
  ) {}

  @Post('/item/create')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async createItem(
    @Body() dto: CreateInventoryItemDto,
    @User() { userId }: payloadType,
  ) {
    const data = await this.inventoryService.createItem(userId, dto);
    return this.results.message(data, 'inventory.item_created');
  }

  @Post('/item/update')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async updateItem(
    @Body() dto: UpdateInventoryItemDto,
    @User() { userId }: payloadType,
  ) {
    const data = await this.inventoryService.updateItem(userId, dto);
    return this.results.message(data, 'inventory.item_updated');
  }

  @Post('/import')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async importInventory(
    @Body() dto: ImportInventoryDto,
    @User() { userId }: payloadType,
  ) {
    const data = await this.inventoryService.importMany(userId, dto);
    return this.results.message(data, 'inventory.import_done');
  }

  @Delete('/item/:id')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async deleteItem(@Param('id') id: string, @User() { userId }: payloadType) {
    const data = await this.inventoryService.deleteItem(userId, id);
    return this.results.message(data, 'inventory.item_deleted');
  }

  @Get('/items')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('inventory:read')
  async listItems(
    @Query() query: ListItemsQueryDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const { items, total } = await this.inventoryService.listItems(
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

  @Get('/item/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('inventory:read')
  async getItem(@Param('id') id: string, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    return this.results.data(
      await this.inventoryService.getItemDetail(ownerId, id),
    );
  }

  @Post('/stock-in')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async stockIn(@Body() dto: StockInDto, @User() { userId }: payloadType) {
    const data = await this.inventoryService.stockIn(userId, dto);
    return this.results.message(data, 'inventory.stock_in_done');
  }

  @Post('/consume')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async consume(@Body() dto: ConsumeStockDto, @User() { userId }: payloadType) {
    const data = await this.inventoryService.consume(userId, dto);
    return this.results.message(data, 'inventory.consume_done');
  }

  @Post('/adjust')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async adjust(
    @Body() dto: AdjustStockDto,
    @User() { userId }: payloadType,
    @Req() req: FastifyRequest,
  ) {
    const data = await this.inventoryService.adjust(
      userId,
      dto,
      undefined,
      undefined,
      req.id,
    );
    return this.results.message(data, 'inventory.adjust_done');
  }

  // Stock proposals (#145): an employee files a movement, the owner decides.
  // Any authenticated role may file; only the owner roles decide. Filing is a
  // stock write for an employee, so it needs `inventory:write` (#258).
  @Post('/proposal/create')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('inventory:write')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async createProposal(
    @Body() dto: CreateProposalDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.inventoryService.createProposal(
      ownerId,
      user.userId,
      dto,
    );
    return this.results.message(data, 'inventory.proposal_created');
  }

  @Post('/proposal/approve')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async approveProposal(
    @Body() dto: DecideProposalDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.inventoryService.approveProposal(
      ownerId,
      user.userId,
      dto,
    );
    return this.results.message(data, 'inventory.proposal_approved');
  }

  @Post('/proposal/reject')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async rejectProposal(
    @Body() dto: DecideProposalDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.inventoryService.rejectProposal(
      ownerId,
      user.userId,
      dto,
    );
    return this.results.message(data, 'inventory.proposal_rejected');
  }

  @Get('/proposals')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('inventory:read')
  async listProposals(
    @Query() query: ListProposalsQueryDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.inventoryService.listProposals(ownerId, query);
    return this.results.message(data, 'inventory.proposals_fetched');
  }

  @Get('/proposal/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('inventory:read')
  async getProposal(@Param('id') id: string, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.inventoryService.getProposal(ownerId, id);
    return this.results.message(data, 'inventory.proposal_fetched');
  }

  @Get('/transactions')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('inventory:read')
  async getTransactions(
    @Query() query: ListTransactionsQueryDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const { transactions, total } = await this.inventoryService.getTransactions(
      ownerId,
      query,
    );
    return this.results.paginated(
      transactions,
      query.pageNumber,
      query.pageSize,
      total,
    );
  }

  @Get('/valuation')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('inventory:read')
  async getValuation(@User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    return this.results.data(await this.inventoryService.getValuation(ownerId));
  }

  @Get('/low-stock')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('inventory:read')
  async getLowStock(@User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const items = await this.inventoryService.getLowStock(ownerId);
    return this.results.data({ items, total: items.length });
  }

  @Get('/expiring')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('inventory:read')
  async getExpiring(
    @Query() query: ExpiringQueryDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    // Bound lives in the DTO (`@Max(365)`); the default when omitted is 30.
    const days = query.daysOrDefault;
    const batches = await this.inventoryService.getExpiring(ownerId, days);
    return this.results.data({ batches, total: batches.length, days });
  }

  // Current stock levels as a streamed CSV download (#113). Takeover, not
  // passthrough: the global `ResponseInterceptor` can only carry JSON, so a
  // stream returned normally would be enveloped into one. With a plain
  // `@Res()` the framework skips its own send (`isResponseHandled`), the
  // handler owns the socket, and errors thrown before headers flush still
  // flow through `AllExceptionsFilter` as JSON. Rows stream page by page —
  // the whole table is never buffered.
  @Get('/export')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('inventory:read')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async exportInventory(@Res() res: FastifyReply, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const { stream, filename } = await this.inventoryService.exportCsv(ownerId);
    res.header('Content-Type', 'text/csv; charset=utf-8');
    res.header('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(stream);
  }
}
