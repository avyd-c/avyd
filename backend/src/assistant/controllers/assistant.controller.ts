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
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { Roles } from 'src/auth/decorators/roles.decorator';
import { User } from 'src/common/decorators/User';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from 'src/common/response/response.factory';
import { ExecuteAssistantDto } from '../dto/execute-assistant.dto';
import { MessageAssistantDto } from '../dto/message-assistant.dto';
import { ListConversationsQueryDto } from '../dto/conversation-assistant.dto';
import { AssistantConversationService } from '../services/assistant-conversation.service';
import { AssistantService } from '../services/assistant.service';
import { OwnerOnlyGuard } from '../guards/owner-only.guard';

/**
 * The owner's assistant: two AI routes and the four conversation routes.
 *
 * All six are authenticated and owner/admin-only. `OwnerOnlyGuard` runs before
 * `RolesGuard` so an employee is refused with the translated
 * `assistant.owner_only` key instead of the guard framework's generic English
 * message. What the owner may read and change is still decided in a service,
 * never here: a conversation that belongs to somebody else is a 404 from that
 * service, not a check in this file.
 *
 * Every handler forwards the tenant as `ownerId || userId`: an employee's token
 * carries the business owner in `ownerId`, while an owner's own token may leave
 * it empty, in which case `userId` is the tenant.
 *
 * Throttles are stricter than the global 5/min because each AI turn costs an
 * upstream call — 20 questions a minute for `/message`, and 10 for `/execute`,
 * which is the one that writes. The two conversation routes that mutate (open,
 * delete) take 20/min. Both decorators are required: the global
 * `ThrottlerSkipGuard` reads a metadata key `@nestjs/throttler` v6 never writes,
 * so `@Throttle` alone enforces nothing and only the route-level
 * `ThrottlerGuard` applies it.
 */
@Controller('/assistant')
export class AssistantController {
  constructor(
    private readonly assistantService: AssistantService,
    private readonly conversationService: AssistantConversationService,
    private readonly results: ResponseFactory,
  ) {}

  @Post('/message')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, OwnerOnlyGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async message(@Body() dto: MessageAssistantDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    return this.results.data(await this.assistantService.message(ownerId, dto));
  }

  @Post('/execute')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, OwnerOnlyGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async execute(@Body() dto: ExecuteAssistantDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.assistantService.execute(ownerId, dto);
    // A partial write is still 200; only the message tells the owner that
    // part of the confirmed change did not land.
    return this.results.message(
      data,
      data.ok === false
        ? 'assistant.action_partial'
        : 'assistant.action_executed',
    );
  }

  /** Paging only — a thread list an owner cannot narrow is still small. */
  @Get('/conversations')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, OwnerOnlyGuard, RolesGuard)
  async listConversations(
    @Query() query: ListConversationsQueryDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const { items, total } = await this.conversationService.list(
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

  /** No body: an empty thread is the whole request. */
  @Post('/conversations')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, OwnerOnlyGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async createConversation(@User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    return this.results.data(await this.conversationService.create(ownerId));
  }

  /**
   * `:id` is read as text and validated in the service: an id that is not a
   * UUID is an absent conversation, the same answer a foreign one gets.
   */
  @Get('/conversations/:id')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, OwnerOnlyGuard, RolesGuard)
  async getConversation(@Param('id') id: string, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    return this.results.data(
      await this.conversationService.findOwned(ownerId, id),
    );
  }

  /**
   * Platform-admin quality aggregates (سند §۷): turn counts, token use,
   * latency, grounding failures and per-tool volumes. Admin role only —
   * an owner token never reads cross-tenant telemetry.
   */
  @Get('/admin/metrics')
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async adminMetrics(@Query('days') days?: string) {
    const parsed = Number(days);
    const window = Number.isInteger(parsed)
      ? Math.min(Math.max(parsed, 1), 90)
      : 30;
    return this.results.data(await this.conversationService.metrics(window));
  }

  @Delete('/conversations/:id')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, OwnerOnlyGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async deleteConversation(@Param('id') id: string, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.conversationService.remove(ownerId, id);
    return this.results.message(data, 'assistant.conversation_deleted');
  }
}
