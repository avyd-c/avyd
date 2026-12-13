import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { CapabilitiesGuard } from 'src/auth/guards/capabilities.guard';
import { RequireCapabilities } from 'src/auth/decorators/capabilities.decorator';
import { User } from 'src/common/decorators/User';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from 'src/common/response/response.factory';
import { ReportsService } from './reports.service';
import { GetReportsOverviewDto } from './dto/get-reports-overview.dto';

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
}
