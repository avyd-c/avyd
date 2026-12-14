import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import { FastifyReply } from 'fastify';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { CapabilitiesGuard } from 'src/auth/guards/capabilities.guard';
import { RequireCapabilities } from 'src/auth/decorators/capabilities.decorator';
import { User } from 'src/common/decorators/User';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from 'src/common/response/response.factory';
import { ReportsService } from './reports.service';
import { GetReportsOverviewDto } from './dto/get-reports-overview.dto';
import { GetProfitLossDto } from './dto/get-profit-loss.dto';

@Controller('/reports')
export class ReportsController {
  constructor(
    private readonly reportsService: ReportsService,
    private readonly results: ResponseFactory,
  ) {}

  @Get('/overview')
  // JWT-only, like `/orders/*`: an employee already sees the same sales pulse
  // on the dashboard home, so the aggregate must not be the one screen that
  // 403s them. The payroll-grade `/shift/report` keeps its own role guard.
  // `reports:read` is the employee grant that keeps it that way (#258).
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('reports:read')
  async getOverview(
    @Query() query: GetReportsOverviewDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    // Same rule as `/shift/report`: an employee keeps this overview, but the
    // payroll-grade `shifts` section must be narrowed to the token identity.
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    return this.results.message(
      await this.reportsService.getOverview(ownerId, query, employeeId),
      'reports.overview_fetched',
    );
  }

  // Profit-and-loss statement for one window (#272). Same grant as the
  // overview: `reports:read` is the employee capability for the reports
  // module, and owner/admin bypass capabilities entirely.
  @Get('/profit-loss')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('reports:read')
  async getProfitLoss(
    @Query() query: GetProfitLossDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    return this.results.message(
      await this.reportsService.getProfitLoss(ownerId, query),
      'reports.profit_loss_fetched',
    );
  }

  // The same statement as a CSV download (#272). Takeover, not passthrough:
  // the global `ResponseInterceptor` can only carry JSON, so a CSV string
  // returned normally would be enveloped into one. With a plain `@Res()` the
  // framework skips its own send (`isResponseHandled`), the handler owns the
  // socket, and an error thrown before headers flush still flows through
  // `AllExceptionsFilter` as JSON. Both throttling halves are present because
  // the global `ThrottlerSkipGuard` is inert without `ThrottlerGuard`.
  @Get('/profit-loss/export')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('reports:read')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async exportProfitLoss(
    @Query() query: GetProfitLossDto,
    @Res() res: FastifyReply,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const { csv, filename } = await this.reportsService.exportProfitLossCsv(
      ownerId,
      query,
    );
    res.header('Content-Type', 'text/csv; charset=utf-8');
    res.header('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  }
}
