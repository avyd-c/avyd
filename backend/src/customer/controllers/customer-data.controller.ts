import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { FastifyReply } from 'fastify';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { User } from '../../common/decorators/User';
import { payloadType } from '../../auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from '../../common/response/response.factory';
import { CustomerDataService } from '../services/customer-data.service';
import { ExportCustomerDataDto } from '../dto/export-customer-data.dto';
import { UpdateRetentionPoliciesDto } from '../dto/retention-policy.dto';
import { EraseCustomerDataDto } from '../dto/erase-customer-data.dto';

/**
 * Customer data lifecycle (#229): retention windows, the tenant export and
 * personal-data erasure.
 *
 * `@Roles('user', 'admin')` on every route keeps employee tokens out. The
 * tenant is always `ownerId || userId` from the verified token, never a body
 * or query field, so one business can never reach another's data.
 */
@Controller('/customer/data')
export class CustomerDataController {
  constructor(
    private readonly customerDataService: CustomerDataService,
    private readonly results: ResponseFactory,
  ) {}

  @Get('/export')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  async exportData(
    @Query() query: ExportCustomerDataDto,
    @User() user: payloadType,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const tenantId = user.ownerId || user.userId;
    if (query.formatOrDefault === 'csv') {
      const csv = await this.customerDataService.exportCsv(tenantId);
      res.header('Content-Type', 'text/csv; charset=utf-8');
      res.header(
        'Content-Disposition',
        'attachment; filename="customer-export.csv"',
      );
      res.send(csv);
      // The global ResponseInterceptor can only carry JSON and still maps the
      // returned value. Fastify ignores a second send on a reply the handler
      // already wrote (it logs one warning), so the CSV is what reaches the
      // client. An empty Observable would be worse: lastValueFrom rejects on
      // it and the request would end as a 500.
      return this.results.data(null);
    }
    return this.results.message(
      await this.customerDataService.exportJson(tenantId),
      'customer.data_exported',
    );
  }

  @Get('/retention')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async getRetention(@User() user: payloadType) {
    const tenantId = user.ownerId || user.userId;
    return this.results.data(
      await this.customerDataService.getRetention(tenantId),
    );
  }

  @Post('/retention/update')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async updateRetention(
    @Body() dto: UpdateRetentionPoliciesDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const data = await this.customerDataService.updateRetention(
      tenantId,
      user.userId,
      dto,
    );
    return this.results.message(data, 'customer.retention_updated');
  }

  @Post('/erase')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  async eraseData(
    @Body() dto: EraseCustomerDataDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const result = await this.customerDataService.erase(
      tenantId,
      user.userId,
      dto,
    );
    return this.results.message(
      result,
      result.alreadyErased
        ? 'customer.data_already_erased'
        : 'customer.data_erased',
    );
  }
}
