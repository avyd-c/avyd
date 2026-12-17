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
import { CampaignService } from '../services/campaign.service';
import { CampaignIdParamDto } from '../dto/campaign-id.param.dto';
import { CampaignConsentDto } from '../dto/campaign-consent.dto';
import { CreateCampaignDto } from '../dto/create-campaign.dto';
import { ListCampaignDispatchesDto } from '../dto/list-campaign-dispatches.dto';
import { ListCampaignsDto } from '../dto/list-campaigns.dto';
import { PreviewCampaignDto } from '../dto/preview-campaign.dto';
import { ScheduleCampaignDto } from '../dto/schedule-campaign.dto';
import { SendCampaignDto } from '../dto/send-campaign.dto';
import { TestSendCampaignDto } from '../dto/test-send-campaign.dto';
import { UpdateCampaignDto } from '../dto/update-campaign.dto';

/**
 * Marketing campaigns (#209).
 *
 * Owner-only on purpose: a bulk send spends real money on SMS and speaks in
 * the business's name, so no employee capability opens it (`@Roles` on every
 * route; RolesGuard rejects an employee token before the service runs). The
 * tenant is the token's owner id.
 */
@Controller('/campaign')
export class CampaignController {
  constructor(
    private readonly campaignService: CampaignService,
    private readonly results: ResponseFactory,
  ) {}

  @Get('/')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async listCampaigns(
    @Query() query: ListCampaignsDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const { items, total } = await this.campaignService.list(tenantId, query);
    return this.results.paginated(
      items,
      query.pageNumber,
      query.pageSize,
      total,
    );
  }

  @Get('/:id')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async getCampaignById(
    @Param() params: CampaignIdParamDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    return this.results.data(
      await this.campaignService.getById(tenantId, params.id),
    );
  }

  /** The delivery log of one campaign (recipients, statuses, attempts). */
  @Get('/:id/dispatches')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async listCampaignDispatches(
    @Param() params: CampaignIdParamDto,
    @Query() query: ListCampaignDispatchesDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const { items, total } = await this.campaignService.listDispatches(
      tenantId,
      params.id,
      query,
    );
    return this.results.paginated(
      items,
      query.pageNumber,
      query.pageSize,
      total,
    );
  }

  // Both throttling halves are required: the global ThrottlerSkipGuard is
  // inert, so @Throttle alone enforces nothing without ThrottlerGuard.
  @Post('/create')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async createCampaign(
    @Body() dto: CreateCampaignDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const data = await this.campaignService.create(tenantId, dto);
    return this.results.message(data, 'campaign.created');
  }

  @Post('/update')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async updateCampaign(
    @Body() dto: UpdateCampaignDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const data = await this.campaignService.update(tenantId, dto);
    return this.results.message(data, 'campaign.updated');
  }

  /** Counts, opt-out split and a sample for the current segment. */
  @Post('/preview')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async previewCampaign(
    @Body() dto: PreviewCampaignDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const data = await this.campaignService.preview(tenantId, dto);
    return this.results.message(data, 'campaign.previewed');
  }

  /** One rendered message to an address the owner typed. */
  @Post('/test-send')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  async testSendCampaign(
    @Body() dto: TestSendCampaignDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const data = await this.campaignService.testSend(tenantId, dto);
    // A provider failure is not a validation error, but the wire must not
    // claim «ارسال شد» for a test that delivered nothing.
    return this.results.message(
      data,
      data.failed > 0 ? 'campaign.test_send_failed' : 'campaign.test_sent',
    );
  }

  @Post('/schedule')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async scheduleCampaign(
    @Body() dto: ScheduleCampaignDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    const data = await this.campaignService.schedule(tenantId, dto);
    return this.results.message(
      data,
      dto.scheduledAt ? 'campaign.scheduled' : 'campaign.unscheduled',
    );
  }

  /** Sends now, or retries a failed campaign; idempotent per recipient. */
  @Post('/send')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  async sendCampaign(@Body() dto: SendCampaignDto, @User() user: payloadType) {
    const tenantId = user.ownerId || user.userId;
    const data = await this.campaignService.send(tenantId, dto.campaignId);
    return this.results.message(
      data,
      data.status === 'sent' ? 'campaign.sent' : 'campaign.send_failed',
    );
  }

  /** Opt one customer out of (or back into) marketing messages. */
  @Post('/consent')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async setConsent(@Body() dto: CampaignConsentDto, @User() user: payloadType) {
    const tenantId = user.ownerId || user.userId;
    const data = await this.campaignService.setConsent(tenantId, dto);
    return this.results.message(data, 'campaign.consent_updated');
  }

  @Delete('/:id')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async deleteCampaign(
    @Param() params: CampaignIdParamDto,
    @User() user: payloadType,
  ) {
    const tenantId = user.ownerId || user.userId;
    await this.campaignService.remove(tenantId, params.id);
    return this.results.messageOnly('campaign.deleted');
  }
}
