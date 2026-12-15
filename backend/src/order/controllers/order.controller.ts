import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { CapabilitiesGuard } from 'src/auth/guards/capabilities.guard';
import { Roles } from 'src/auth/decorators/roles.decorator';
import { RequireCapabilities } from 'src/auth/decorators/capabilities.decorator';
import { User } from 'src/common/decorators/User';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from 'src/common/response/response.factory';
import { OrderService } from '../services/order.service';
import { ShiftService } from 'src/employee/services/shift.service';
import { CreatePublicOrderDto } from '../dto/create-public-order.dto';
import { CreateManualOrderDto } from '../dto/create-manual-order.dto';
import { CancelPublicOrderDto } from '../dto/cancel-public-order.dto';
import { ChangeStatusDto } from '../dto/change-status.dto';
import { OrderIdParamDto } from '../dto/order-id.param.dto';
import { SettleDebtDto } from '../dto/settle-debt.dto';
import { ListDebtDto } from '../dto/list-debt.dto';
import { RefundOrderDto } from '../dto/refund-order.dto';
import { RegisterTenderDto } from '../dto/register-tender.dto';
import { InitiateOrderPaymentDto } from '../dto/initiate-order-payment.dto';
import { VerifyOrderPaymentDto } from '../dto/verify-order-payment.dto';

@Controller('/order')
export class OrderController {
  constructor(
    private readonly orderService: OrderService,
    private readonly shiftService: ShiftService,
    private readonly results: ResponseFactory,
  ) {}

  // Public storefront route — no auth guard so QR customers can order
  // without signing in. Generous throttle (60/min) like GET /menu/public/:slug.
  // The global ThrottlerSkipGuard is inert, so @Throttle needs this guard too.
  @Post('/public/:slug')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  async createPublicOrder(
    @Param('slug') slug: string,
    @Body() dto: CreatePublicOrderDto,
  ) {
    const data = await this.orderService.createPublicOrder(slug, dto);
    return this.results.message(data, 'order.order_created');
  }

  @Post('/create')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @Roles('user', 'admin', 'employee')
  @RequireCapabilities('orders:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async createManualOrder(
    @Body() dto: CreateManualOrderDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    // Cashier flow (#143): the register comes from the employee's own open
    // shift inside the service — no register id is ever read from the body.
    if (user.role === 'employee') {
      const data = await this.orderService.createCashierOrder(
        ownerId,
        user.userId,
        dto,
      );
      return this.results.message(data, 'order.order_created');
    }
    const data = await this.orderService.createManualOrder(ownerId, dto);
    return this.results.message(data, 'order.order_created');
  }

  @Post('/public/cancel')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  async cancelPublicOrder(@Body() dto: CancelPublicOrderDto) {
    const data = await this.orderService.cancelPublicOrder(
      dto.orderId,
      dto.cancelToken,
      dto.reason,
    );
    return this.results.message(data, 'order.order_cancelled');
  }

  @Get('/public/track/:id')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  async trackPublicOrder(
    @Param() params: OrderIdParamDto,
    @Query('token') token: string,
  ) {
    return this.results.data(
      await this.orderService.trackPublicOrder(params.id, token ?? ''),
    );
  }

  // Ledger read (#153): list + detail. Declared before `/:id` so `debt`
  // is not captured as an order id. An employee token reads only the debts of
  // its assigned registers (#201); the service pins that scope from the token
  // identity, never from the query.
  @Get('/debt')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('debts:read')
  async listDebts(@Query() query: ListDebtDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    // `page`/`limit` are the legacy positional slots; the employee scope is
    // appended after them so no existing caller changes meaning.
    const data = await this.orderService.listDebts(
      ownerId,
      query,
      undefined,
      undefined,
      employeeId,
    );
    return this.results.message(data, 'order.debt_list_fetched');
  }

  @Get('/debt/:orderId')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('debts:read')
  async getDebtDetail(
    @Param('orderId') orderId: string,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    const data = await this.orderService.getDebtDetail(
      ownerId,
      orderId,
      employeeId,
    );
    return this.results.message(data, 'order.debt_fetched');
  }

  @Get('/:id')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard)
  @RequireCapabilities('orders:read')
  async getOrderById(
    @Param() params: OrderIdParamDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    return this.results.data(
      await this.orderService.getOrderDetail(ownerId, params.id, employeeId),
    );
  }

  // Owner token read (#131): returns the order's `cancelToken` so the owner
  // can hand it to the customer for the public track/cancel calls. Any
  // authenticated role may call — scoping is by ownership in the service, so
  // a foreign id reads as absent (404, never 403). The throttle tier matches
  // the other owner routes (30/min); `ThrottlerGuard` is what applies it —
  // `@Throttle` alone enforces nothing under the global `ThrottlerSkipGuard`.
  @Get('/:id/token')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('orders:read')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async getOwnerToken(
    @Param() params: OrderIdParamDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    return this.results.data(
      await this.orderService.getOwnerToken(ownerId, params.id, employeeId),
    );
  }

  // POST (not PATCH) so browser calls stay within the CORS method allowlist.
  // `ThrottlerGuard` is what actually applies the limit: the global
  // `ThrottlerSkipGuard` reads a `'throttle'` metadata key that
  // `@nestjs/throttler` v6 never writes, so `@Throttle` alone enforces nothing.
  @Post('/status')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @RequireCapabilities('orders:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async changeStatus(
    @Body() dto: ChangeStatusDto,
    @User() user: payloadType,
    @Req() req: FastifyRequest,
  ) {
    const ownerId = user.ownerId || user.userId;
    const actorId = user.role === 'employee' ? user.userId : undefined;
    let cashRegisterId: string | undefined;
    if (actorId) {
      const open = await this.shiftService.getOpenShift(actorId);
      cashRegisterId = (open.shift as { cashRegisterId?: string } | null)
        ?.cashRegisterId;
    }
    const data = await this.orderService.changeStatus(
      ownerId,
      dto.orderId,
      dto.to,
      dto.note,
      actorId,
      cashRegisterId,
      dto.etaMinutes,
      req.id,
    );
    return this.results.message(data, 'order.status_changed');
  }

  // Owner settle of a credit order's ledger row (#152): records one payment
  // against the outstanding balance. `ThrottlerGuard` is what applies the
  // limit — `@Throttle` alone enforces nothing under the global
  // `ThrottlerSkipGuard`. An employee token may only settle orders on its
  // assigned registers (#201), and every settlement is audited.
  @Post('/debt/settle')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @Roles('user', 'admin', 'employee')
  @RequireCapabilities('debts:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async settleDebt(@Body() dto: SettleDebtDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    const data = await this.orderService.settleDebt(
      ownerId,
      dto.orderId,
      dto.amount,
      employeeId,
    );
    return this.results.message(data, 'order.debt_settled');
  }

  // Owner/employee refund of an order (#198): one amount per call, replay-safe
  // through the caller's idempotency key. `ThrottlerGuard` is what applies the
  // limit — `@Throttle` alone enforces nothing under the global
  // `ThrottlerSkipGuard`. The service keeps ownership and register scope, so a
  // foreign order is a 404, never a 403.
  @Post('/refund')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @Roles('user', 'admin', 'employee')
  @RequireCapabilities('orders:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async refundOrder(
    @Body() dto: RefundOrderDto,
    @User() user: payloadType,
    @Req() req: FastifyRequest,
  ) {
    const ownerId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    const data = await this.orderService.refundOrder(ownerId, dto, {
      employeeId,
      actorRole: user.role,
      requestId: req.id,
    });
    return this.results.message(data, 'order.refund_created');
  }

  // Owner/employee tender against an order (#310): one payment per call,
  // replay-safe through the caller's idempotency key. `ThrottlerGuard` is what
  // applies the limit — `@Throttle` alone enforces nothing under the global
  // `ThrottlerSkipGuard`. The service keeps ownership and register scope, so a
  // foreign order is a 404, never a 403.
  @Post('/tender')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @Roles('user', 'admin', 'employee')
  @RequireCapabilities('orders:write')
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async registerTender(
    @Body() dto: RegisterTenderDto,
    @User() user: payloadType,
    @Req() req: FastifyRequest,
  ) {
    const ownerId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    const data = await this.orderService.registerTender(ownerId, dto, {
      employeeId,
      actorRole: user.role,
      requestId: req.id,
    });
    return this.results.message(data, 'order.tender_registered');
  }

  // Starts one online payment for an order (#311): the amount is
  // server-derived (the remaining balance), the authority comes from
  // Zarinpal, and the tender is written only by the verified callback.
  // `ThrottlerGuard` is what applies the limit — `@Throttle` alone enforces
  // nothing under the global `ThrottlerSkipGuard`.
  @Post('/payment/initiate')
  @UseGuards(JwtAuthGuard, RolesGuard, CapabilitiesGuard, ThrottlerGuard)
  @Roles('user', 'admin', 'employee')
  @RequireCapabilities('orders:write')
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  async initiateOrderPayment(
    @Body() dto: InitiateOrderPaymentDto,
    @User() user: payloadType,
    @Req() req: FastifyRequest,
  ) {
    const ownerId = user.ownerId || user.userId;
    const employeeId = user.role === 'employee' ? user.userId : undefined;
    const data = await this.orderService.initiateOrderPayment(ownerId, dto, {
      employeeId,
      actorRole: user.role,
      requestId: req.id,
    });
    return this.results.message(data, 'order.payment_initiated');
  }

  // Public gateway callback (#311): Zarinpal redirects the customer's browser
  // back with `Authority`/`Status` and no session, so this route has no auth
  // guard. `Authority` is the capability: the order is resolved from the
  // unique authority on the payment intent, never from a client order id.
  // Generous throttle (60/min) like the other public routes; `ThrottlerGuard`
  // is what applies it.
  @Post('/payment/verify')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async verifyOrderPayment(@Body() dto: VerifyOrderPaymentDto) {
    const data = await this.orderService.verifyOrderPayment(dto);
    return this.results.message(
      data,
      data.status === 'paid'
        ? 'order.payment_verified'
        : 'order.payment_failed',
    );
  }
}
