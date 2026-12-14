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
import { ExpenseService } from '../services/expense.service';
import { CreateExpenseDto } from '../dto/create-expense.dto';
import { UpdateExpenseDto } from '../dto/update-expense.dto';
import { ListExpensesDto } from '../dto/list-expenses.dto';
import { ExpenseIdParamDto } from '../dto/expense-id.param.dto';

@Controller('/expense')
export class ExpenseController {
  constructor(
    private readonly expenseService: ExpenseService,
    private readonly results: ResponseFactory,
  ) {}

  @Get('/')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('expenses:read')
  async listExpenses(
    @Query() query: ListExpensesDto,
    @User() user: payloadType,
  ) {
    // The tenant is the owner, never the employee id: an employee token's
    // `userId` is its own row and would read an empty tenant.
    const tenantId = user.ownerId || user.userId;
    const { items, total } = await this.expenseService.list(tenantId, query);
    return this.results.paginated(
      items,
      query.pageNumber,
      query.pageSize,
      total,
    );
  }

  @Get('/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('expenses:read')
  async getExpenseById(
    @Param() params: ExpenseIdParamDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    return this.results.data(
      await this.expenseService.getById(tenantId, params.id),
    );
  }

  // Both throttling halves are required: the global ThrottlerSkipGuard is
  // inert, so @Throttle alone enforces nothing without ThrottlerGuard.
  @Post('/create')
  @Roles('user', 'admin', 'employee')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('expenses:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async createExpense(
    @Body() dto: CreateExpenseDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    const data = await this.expenseService.create(tenantId, dto, employeeId);
    return this.results.message(data, 'expense.created');
  }

  @Post('/update')
  @Roles('user', 'admin', 'employee')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('expenses:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async updateExpense(
    @Body() dto: UpdateExpenseDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    const data = await this.expenseService.update(tenantId, dto, employeeId);
    return this.results.message(data, 'expense.updated');
  }

  @Delete('/:id')
  @Roles('user', 'admin', 'employee')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('expenses:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async deleteExpense(
    @Param() params: ExpenseIdParamDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    await this.expenseService.remove(tenantId, params.id, employeeId);
    return this.results.messageOnly('expense.deleted');
  }
}
