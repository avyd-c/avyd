import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { Roles } from 'src/auth/decorators/roles.decorator';
import { ResponseFactory } from 'src/common/response/response.factory';
import { AuditService } from '../services/audit.service';
import { ListAuditLogsDto } from '../dto/list-audit-logs.dto';

@Controller('/audit')
export class AuditController {
  constructor(
    private readonly auditService: AuditService,
    private readonly results: ResponseFactory,
  ) {}

  // Read-only, so like the other admin reads it carries no throttle; the
  // `@Roles('admin')` + guard trio is what keeps the log admin-only.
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
