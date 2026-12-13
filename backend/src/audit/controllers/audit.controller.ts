import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { Roles } from 'src/auth/decorators/roles.decorator';
import { User } from 'src/common/decorators/User';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from 'src/common/response/response.factory';
import { AuditService } from '../services/audit.service';
import {
  ListAuditLogsDto,
  ListTenantAuditLogsDto,
} from '../dto/list-audit-logs.dto';

@Controller('/audit')
export class AuditController {
  constructor(
    private readonly auditService: AuditService,
    private readonly results: ResponseFactory,
  ) {}

  // Owner view (#206): the tenant's own rows only. `ownerId` is read from the
  // token and enforced by the service; the query cannot widen it. Roles are
  // explicit because employees must not read the business's audit history.
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('/tenant')
  async listTenantAuditLogs(
    @Query() query: ListTenantAuditLogsDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const { items, total } = await this.auditService.listTenantAuditLogs(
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

  // Read-only, so like the other admin reads it carries no throttle; the
  // `@Roles('admin')` + guard trio is what keeps the log admin-only. `ownerId`
  // is the cross-tenant filter (#206); unset lists every tenant.
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('/')
  async listAuditLogs(@Query() query: ListAuditLogsDto) {
    const { items, total } = await this.auditService.listAuditLogs(query);
    return this.results.paginated(
      items,
      query.pageNumber,
      query.pageSize,
      total,
    );
  }
}
