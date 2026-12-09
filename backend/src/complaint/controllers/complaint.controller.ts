import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { Roles } from 'src/auth/decorators/roles.decorator';
import { User } from 'src/common/decorators/User';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from 'src/common/response/response.factory';
import { ComplaintService } from '../services/complaint.service';
import { CreatePublicComplaintDto } from '../dto/create-public-complaint.dto';
import { ListComplaintsDto } from '../dto/list-complaints.dto';
import { UpdateComplaintDto } from '../dto/update-complaint.dto';
import { ComplaintIdParamDto } from '../dto/complaint-id.param.dto';

@Controller('/complaint')
export class ComplaintController {
  constructor(
    private readonly complaintService: ComplaintService,
    private readonly results: ResponseFactory,
  ) {}

  // Public storefront route — no auth guard so QR customers can file a
  // complaint without signing in. Generous throttle (60/min) like
  // POST /order/public/:slug. `ThrottlerGuard` is what applies the limit —
  // `@Throttle` alone enforces nothing under the global ThrottlerSkipGuard.
  @Post('/public/create')
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @UseGuards(ThrottlerGuard)
  async createPublicComplaint(@Body() dto: CreatePublicComplaintDto) {
    const data = await this.complaintService.createPublicComplaint(dto);
    return this.results.message(data, 'complaint.complaint_created');
  }

  @Get('/')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Roles('user', 'admin')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async listComplaints(
    @Query() query: ListComplaintsDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const { items, total } = await this.complaintService.listComplaints(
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

  @Get('/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Roles('user', 'admin')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async getComplaintById(
    @Param() params: ComplaintIdParamDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    return this.results.data(
      await this.complaintService.getComplaintDetail(ownerId, params.id),
    );
  }

  // POST (not PATCH) so the call stays consistent with the module's
  // route convention (`GET /`, `GET /:id`, `POST /create`, `POST /update`).
  @Post('/update')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Roles('user', 'admin')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async updateComplaint(
    @Body() dto: UpdateComplaintDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.complaintService.updateComplaint(ownerId, dto);
    return this.results.message(data, 'complaint.complaint_updated');
  }
}
