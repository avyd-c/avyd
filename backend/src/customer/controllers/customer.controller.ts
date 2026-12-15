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
import { CustomerService } from '../services/customer.service';
import { LoyaltyService } from '../services/loyalty.service';
import { CreateCustomerDto } from '../dto/create-customer.dto';
import { UpdateCustomerDto } from '../dto/update-customer.dto';
import { ListCustomersDto } from '../dto/list-customers.dto';
import { ListCustomerPointsDto } from '../dto/list-customer-points.dto';
import { CustomerIdParamDto } from '../dto/customer-id.param.dto';

@Controller('/customer')
export class CustomerController {
  constructor(
    private readonly customerService: CustomerService,
    private readonly loyaltyService: LoyaltyService,
    private readonly results: ResponseFactory,
  ) {}

  @Get('/')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('customers:read')
  async listCustomers(
    @Query() query: ListCustomersDto,
    @User() user: payloadType,
  ) {
    // The tenant is the owner, never the employee id: an employee token's
    // `userId` is its own row and would read an empty tenant.
    const tenantId = user.ownerId || user.userId;
    const { items, total } = await this.customerService.list(tenantId, query);
    return this.results.paginated(
      items,
      query.pageNumber,
      query.pageSize,
      total,
    );
  }

  @Get('/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('customers:read')
  async getCustomerById(
    @Param() params: CustomerIdParamDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    return this.results.data(
      await this.customerService.getById(tenantId, params.id),
    );
  }

  /**
   * The loyalty balance and ledger page of one customer (#322).
   *
   * Same guard stack as `GET /customer/:id` (an employee needs
   * `customers:read`), no throttle, and the tenant is `ownerId || userId`:
   * the service resolves the customer inside that tenant, so a foreign id is
   * a 404. The plan gate (`loyalty` capability) is the service's 403.
   */
  @Get('/:id/points')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('customers:read')
  async getCustomerPoints(
    @Param() params: CustomerIdParamDto,
    @Query() query: ListCustomerPointsDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    return this.results.message(
      await this.loyaltyService.getCustomerPoints(tenantId, params.id, query),
      'customer.loyalty_points_retrieved',
    );
  }

  // Both throttling halves are required: the global ThrottlerSkipGuard is
  // inert, so @Throttle alone enforces nothing without ThrottlerGuard.
  @Post('/create')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async createCustomer(
    @Body() dto: CreateCustomerDto,
    @User() { userId }: payloadType,
  ) {
    const data = await this.customerService.create(userId, dto);
    return this.results.message(data, 'customer.customer_created');
  }

  @Post('/update')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async updateCustomer(
    @Body() dto: UpdateCustomerDto,
    @User() { userId }: payloadType,
  ) {
    const data = await this.customerService.update(userId, dto);
    return this.results.message(data, 'customer.customer_updated');
  }

  @Delete('/:id')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async deleteCustomer(
    @Param() params: CustomerIdParamDto,
    @User() { userId }: payloadType,
  ) {
    await this.customerService.remove(userId, params.id);
    return this.results.messageOnly('customer.customer_deleted');
  }
}
