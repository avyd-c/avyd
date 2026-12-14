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
import { Roles } from '../../auth/decorators/roles.decorator';
import { RequireCapabilities } from '../../auth/decorators/capabilities.decorator';
import { User } from '../../common/decorators/User';
import { payloadType } from '../../auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from '../../common/response/response.factory';
import { TableService } from '../services/table.service';
import { CreateTableDto } from '../dto/create-table.dto';
import { UpdateTableDto } from '../dto/update-table.dto';
import { ListTablesDto } from '../dto/list-tables.dto';
import { TableIdParamDto } from '../dto/table-id.param.dto';

@Controller('/table')
export class TableController {
  constructor(
    private readonly tableService: TableService,
    private readonly results: ResponseFactory,
  ) {}

  @Get('/')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('tables:read')
  async listTables(@Query() query: ListTablesDto, @User() user: payloadType) {
    // The tenant is the owner, never the employee id: an employee token's
    // `userId` is its own row and would read an empty tenant.
    const tenantId = user.ownerId || user.userId;
    const { items, total } = await this.tableService.list(tenantId, query);
    return this.results.paginated(
      items,
      query.pageNumber,
      query.pageSize,
      total,
    );
  }

  @Get('/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('tables:read')
  async getTableById(
    @Param() params: TableIdParamDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    return this.results.data(
      await this.tableService.getById(tenantId, params.id),
    );
  }

  // Both throttling halves are required: the global ThrottlerSkipGuard is
  // inert, so @Throttle alone enforces nothing without ThrottlerGuard.
  @Post('/create')
  @Roles('user', 'admin', 'employee')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('tables:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async createTable(@Body() dto: CreateTableDto, @User() user: payloadType) {
    const tenantId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    const data = await this.tableService.create(tenantId, dto, employeeId);
    return this.results.message(data, 'table.created');
  }

  @Post('/update')
  @Roles('user', 'admin', 'employee')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('tables:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async updateTable(@Body() dto: UpdateTableDto, @User() user: payloadType) {
    const tenantId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    const data = await this.tableService.update(tenantId, dto, employeeId);
    return this.results.message(data, 'table.updated');
  }

  @Delete('/:id')
  @Roles('user', 'admin', 'employee')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('tables:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async deleteTable(
    @Param() params: TableIdParamDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    await this.tableService.remove(tenantId, params.id, employeeId);
    return this.results.messageOnly('table.deleted');
  }
}
