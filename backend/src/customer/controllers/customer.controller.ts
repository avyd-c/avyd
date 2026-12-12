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
import { Roles } from '../../auth/decorators/roles.decorator';
import { User } from '../../common/decorators/User';
import { payloadType } from '../../auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from '../../common/response/response.factory';
import { CustomerService } from '../services/customer.service';
import { CreateCustomerDto } from '../dto/create-customer.dto';
import { UpdateCustomerDto } from '../dto/update-customer.dto';
import { ListCustomersDto } from '../dto/list-customers.dto';
import { CustomerIdParamDto } from '../dto/customer-id.param.dto';

@Controller('/customer')
export class CustomerController {
  constructor(
    private readonly customerService: CustomerService,
    private readonly results: ResponseFactory,
  ) {}

  @Get('/')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async listCustomers(
    @Query() query: ListCustomersDto,
    @User() { userId }: payloadType,
  ) {
    const { items, total } = await this.customerService.list(userId, query);
    return this.results.paginated(
      items,
      query.pageNumber,
      query.pageSize,
      total,
    );
  }

  @Get('/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async getCustomerById(
    @Param() params: CustomerIdParamDto,
    @User() { userId }: payloadType,
  ) {
    return this.results.data(
      await this.customerService.getById(userId, params.id),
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
