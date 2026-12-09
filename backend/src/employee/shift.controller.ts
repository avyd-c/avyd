import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { Roles } from 'src/auth/decorators/roles.decorator';
import { User } from 'src/common/decorators/User';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from 'src/common/response/response.factory';
import { ShiftService } from './services/shift.service';
import {
  ClockInDto,
  ClockOutDto,
  ShiftIdParamDto,
  ShiftListQueryDto,
  ShiftPerformanceQueryDto,
  ShiftReportQueryDto,
} from './dto/shift.dto';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';

@Controller('/shift')
export class ShiftController {
  constructor(
    private readonly service: ShiftService,
    private readonly results: ResponseFactory,
  ) {}

  @Post('/clock-in')
  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async clockIn(@Body() dto: ClockInDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const role = user.role;
    // Employee callers clock themselves in: the body value is ignored and the
    // token identity is used. Owner callers with an absent/null employeeId
    // self-open (employeeId null); an explicit UUID opens for that employee.
    let employeeId: string | null | undefined = dto.employeeId;
    if (role === 'employee') employeeId = user.userId;
    else if (employeeId === undefined) employeeId = null;
    const data = await this.service.clockIn(
      ownerId,
      employeeId ?? null,
      dto.cashRegisterId,
      dto.openingCash,
    );
    return this.results.message(data, 'shift.clocked_in');
  }

  @Post('/clock-out')
  @UseGuards(JwtAuthGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async clockOut(@Body() dto: ClockOutDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : null;
    const data = await this.service.clockOut(
      ownerId,
      dto.shiftId,
      employeeId,
      dto.closingCash,
      dto.notes,
    );
    return this.results.message(data, 'shift.clocked_out');
  }

  @Get('/open')
  @UseGuards(JwtAuthGuard)
  async open(@User() user: payloadType) {
    if (user.role === 'employee') {
      const data = await this.service.getOpenShift(user.userId);
      return this.results.message(data, 'shift.open_fetched');
    }
    const ownerId = user.ownerId || user.userId;
    const data = await this.service.getOpenOwnerShift(ownerId);
    return this.results.message(data, 'shift.open_fetched');
  }

  @Get('/')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('user', 'admin', 'employee')
  async list(@Query() query: ShiftListQueryDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const forcedEmployeeId = user.role === 'employee' ? user.userId : undefined;
    const data = await this.service.list(ownerId, query, forcedEmployeeId);
    return this.results.message(data, 'shift.list_fetched');
  }

  @Get('/performance')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('user', 'admin', 'employee')
  async performance(
    @Query() query: ShiftPerformanceQueryDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const forcedEmployeeId = user.role === 'employee' ? user.userId : undefined;
    const data = await this.service.performance(
      ownerId,
      query,
      forcedEmployeeId,
    );
    return this.results.message(data, 'shift.performance_fetched');
  }

  @Get('/report')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('user', 'admin', 'employee')
  async report(@Query() query: ShiftReportQueryDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const forcedEmployeeId = user.role === 'employee' ? user.userId : undefined;
    const data = await this.service.report(ownerId, query, forcedEmployeeId);
    return this.results.message(data, 'shift.report_fetched');
  }

  @Get('/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('user', 'admin')
  async getOne(@Param() params: ShiftIdParamDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.service.getShift(ownerId, params.id);
    return this.results.message(data, 'shift.fetched');
  }
}
