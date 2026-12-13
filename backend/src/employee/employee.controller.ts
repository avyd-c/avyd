import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { Roles } from 'src/auth/decorators/roles.decorator';
import { User } from 'src/common/decorators/User';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from 'src/common/response/response.factory';
import { EmployeeService } from './services/employee.service';
import {
  CreateEmployeeDto,
  UpdateEmployeeBodyDto,
  EmployeeIdParamDto,
} from './dto/create-employee.dto';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';

@Controller('/employee')
export class EmployeeController {
  constructor(
    private readonly employeeService: EmployeeService,
    private readonly results: ResponseFactory,
  ) {}

  @Post('/create')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Roles('user', 'admin')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async create(@Body() dto: CreateEmployeeDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.employeeService.create(ownerId, dto);
    return this.results.message(data, 'employee.created');
  }

  @Get('/')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('user', 'admin')
  async list(@User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.employeeService.list(ownerId);
    return this.results.message(data, 'employee.list_fetched');
  }

  @Get('/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('user', 'admin')
  async get(@Param() params: EmployeeIdParamDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.employeeService.get(ownerId, params.id);
    return this.results.message(data, 'employee.fetched');
  }

  @Post('/update')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Roles('user', 'admin')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async update(
    @Body() body: UpdateEmployeeBodyDto,
    @User() user: payloadType,
    @Req() req: FastifyRequest,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.employeeService.update(
      ownerId,
      body.id,
      body,
      req.id,
    );
    return this.results.message(data, 'employee.updated');
  }

  @Delete('/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Roles('user', 'admin')
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async remove(
    @Param() params: EmployeeIdParamDto,
    @User() user: payloadType,
    @Req() req: FastifyRequest,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.employeeService.remove(ownerId, params.id, req.id);
    return this.results.message(data, 'employee.deleted');
  }
}
