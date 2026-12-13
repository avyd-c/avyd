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
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { CapabilitiesGuard } from 'src/auth/guards/capabilities.guard';
import { Roles } from 'src/auth/decorators/roles.decorator';
import { RequireCapabilities } from 'src/auth/decorators/capabilities.decorator';
import { User } from 'src/common/decorators/User';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from 'src/common/response/response.factory';
import { CashRegisterService } from './services/cash-register.service';
import {
  CreateCashRegisterDto,
  UpdateCashRegisterBodyDto,
  CashRegisterIdParamDto,
  CashRegisterReportQueryDto,
} from './dto/cash-register.dto';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';

@Controller('/cash-register')
export class CashRegisterController {
  constructor(
    private readonly service: CashRegisterService,
    private readonly results: ResponseFactory,
  ) {}

  @Post('/create')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Roles('user', 'admin')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async create(@Body() dto: CreateCashRegisterDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.service.create(ownerId, dto);
    return this.results.message(data, 'cash_register.created');
  }

  @Get('/')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @Roles('user', 'admin', 'employee')
  @RequireCapabilities('registers:read')
  async list(@User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    if (user.role === 'employee') {
      const data = await this.service.listForEmployee(ownerId, user.userId);
      return this.results.message(data, 'cash_register.list_fetched');
    }
    const data = await this.service.list(ownerId);
    return this.results.message(data, 'cash_register.list_fetched');
  }

  @Get('/:id/report')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('user', 'admin')
  async report(
    @Param() params: CashRegisterIdParamDto,
    @Query() query: CashRegisterReportQueryDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.service.report(ownerId, params.id, query);
    return this.results.message(data, 'cash_register.report_fetched');
  }

  @Post('/update')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Roles('user', 'admin')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async update(
    @Body() body: UpdateCashRegisterBodyDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.service.update(ownerId, body.id, body);
    return this.results.message(data, 'cash_register.updated');
  }

  @Delete('/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Roles('user', 'admin')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async remove(
    @Param() params: CashRegisterIdParamDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.service.remove(ownerId, params.id);
    return this.results.message(data, 'cash_register.deleted');
  }
}
