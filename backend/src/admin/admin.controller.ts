import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AdminService } from './admin.service';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { Roles } from 'src/auth/decorators/roles.decorator';
import { User } from 'src/common/decorators/User';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { AdminUpdateUserDto } from './dto/admin-update-user.dto';
import { AdminUpdatePlanDto } from './dto/admin-update-plan.dto';
import { AdminUpdateSubscriptionDto } from './dto/admin-update-subscription.dto';
import { CreateDiscountDto } from 'src/subscription/dto/create-discount.dto';
import { UpdateDiscountDto } from 'src/subscription/dto/update-discount.dto';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ResponseFactory } from 'src/common/response/response.factory';
import { ListUsersQueryDto } from 'src/user/dto/list-users.dto';
import { ListDiscountsQueryDto } from 'src/subscription/dto/list-discounts.dto';
import { ListSubscriptionsQueryDto } from 'src/subscription/dto/list-subscriptions.dto';
import { UserIdParamDto } from 'src/user/dto/user-id.param.dto';
import { UploadForm } from 'src/upload/decorators/upload-form.decorator';
import { OrderService } from 'src/order/services/order.service';
import { ListAdminOrdersDto } from 'src/order/dto/list-admin-orders.dto';
import { OrderIdParamDto } from 'src/order/dto/order-id.param.dto';

@Controller('/admin')
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly orderService: OrderService,
    private readonly results: ResponseFactory,
  ) {}

  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('/users')
  async getUsers(@Query() query: ListUsersQueryDto) {
    const { items, total } = await this.adminService.getUsers(query);
    return this.results.paginated(
      items,
      query.pageNumber,
      query.pageSize,
      total,
    );
  }

  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('/user/:id')
  async getUser(@Param() params: UserIdParamDto) {
    const data = await this.adminService.getUser(params.id);
    return this.results.message(data, 'user.info_sent_successfully');
  }

  // Guards are required here: the global `ThrottlerSkipGuard` reads a `'throttle'`
  // metadata key that `@nestjs/throttler` v6 never writes, so `@Throttle` alone
  // enforces nothing and only a route-level `ThrottlerGuard` applies the limit.
  // The two admin mutations below carry it; the reads above it deliberately do not.
  //
  // Multipart runs through `@UploadForm` like every other form route: the
  // interceptor reassembles bracket paths (`workingDays[0]`), stores the logo,
  // deletes it again when the handler throws, and replaces `req.body` — so the
  // global pipe validates `AdminUpdateUserDto` with `forbidNonWhitelisted` and
  // no hand-rolled parsing or second validator is needed (D7).
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  @UploadForm('./uploads/logos')
  @Post('/user/:id')
  async updateUser(
    @Param() params: UserIdParamDto,
    @Body() dto: AdminUpdateUserDto,
    @User() user: payloadType,
  ) {
    const data = await this.adminService.updateUser(
      params.id,
      dto,
      user.userId,
    );
    return this.results.message(data, 'user.info_updated_successfully');
  }

  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  @Delete('/user/:id')
  async deleteUser(@Param() params: UserIdParamDto, @User() user: payloadType) {
    const userid = user.userId;
    if (params.id === userid)
      throw new BadRequestException('admin.user_cannot_delete_self');
    await this.adminService.deleteUser(params.id, userid);
    return this.results.messageOnly('admin.user_deleted');
  }

  // The admin catalogue: every plan, retired ones included, so an admin can
  // re-activate a plan the storefront no longer offers. Read-only, so like the
  // reads above it carries no throttle; `@Roles('admin')` sits above both
  // guards, which is where Nest reads it from.
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('/plans')
  async getPlans() {
    return this.results.message(
      await this.adminService.getPlans(),
      'subscription.plans_fetched',
    );
  }

  // A JSON body, not a form: no `@UploadForm` and no interceptor, so the
  // global pipe validates `AdminUpdatePlanDto` directly and `key`, `sortOrder`
  // and `limits` are a 400. Throttled like the other admin mutations, and both
  // halves are required — see the note above `updateUser`.
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  @Post('/plans/update')
  async updatePlan(@Body() dto: AdminUpdatePlanDto, @User() user: payloadType) {
    return this.results.message(
      await this.adminService.updatePlan(dto, user.userId),
      'subscription.plan_updated',
    );
  }

  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('/orders')
  async getOrders(@Query() query: ListAdminOrdersDto) {
    const { items, total } = await this.orderService.adminListOrders(query);
    return this.results.paginated(
      items,
      query.pageNumber,
      query.pageSize,
      total,
    );
  }

  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('/order/:id')
  async getOrder(@Param() params: OrderIdParamDto) {
    const data = await this.orderService.adminGetOrder(params.id);
    return this.results.data(data);
  }

  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('/analytics')
  async getAnalytics() {
    const data = await this.adminService.getAnalytics();
    return this.results.data(data);
  }

  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('/discounts')
  async getDiscounts(@Query() query: ListDiscountsQueryDto) {
    const {
      items,
      total,
      page: p,
      limit: l,
    } = await this.adminService.getDiscounts(query);
    return this.results.paginated(items, p, l, total);
  }

  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('/discount/:id')
  async getDiscount(@Param() params: { id: string }) {
    return this.results.message(
      await this.adminService.getDiscount(params.id),
      'subscription.discount_validated',
    );
  }

  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  @Post('/discount/create')
  async createDiscount(
    @Body() dto: CreateDiscountDto,
    @User() user: payloadType,
  ) {
    return this.results.message(
      await this.adminService.createDiscount(dto, user.userId),
      'subscription.discount_created',
    );
  }

  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  @Post('/discount/update')
  async updateDiscount(
    @Body() dto: UpdateDiscountDto,
    @User() user: payloadType,
  ) {
    return this.results.message(
      await this.adminService.updateDiscount(dto, user.userId),
      'subscription.discount_updated',
    );
  }

  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  @Delete('/discount/:id')
  async deleteDiscount(
    @Param() params: { id: string },
    @User() user: payloadType,
  ) {
    await this.adminService.deleteDiscount(params.id, user.userId);
    return this.results.messageOnly('subscription.discount_deleted');
  }

  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Get('/subscriptions')
  async getSubscriptions(@Query() query: ListSubscriptionsQueryDto) {
    const result = await this.adminService.getSubscriptions(query);
    return this.results.paginated(
      result.items,
      result.page,
      result.limit,
      result.total,
    );
  }

  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  @Post('/subscription/update')
  async updateSubscription(
    @Body() dto: AdminUpdateSubscriptionDto,
    @User() user: payloadType,
  ) {
    const data = await this.adminService.updateSubscription(dto, user.userId);
    return this.results.message(data, 'subscription.subscription_updated');
  }

  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  @Delete('/subscription/:id')
  async deleteSubscription(
    @Param() params: { id: string },
    @User() user: payloadType,
  ) {
    await this.adminService.deleteSubscription(params.id, user.userId);
    return this.results.messageOnly('subscription.subscription_deleted');
  }
}
