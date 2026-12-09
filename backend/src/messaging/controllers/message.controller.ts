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
import { MessageService } from '../services/message.service';
import { CreateMessageDto } from '../dto/create-message.dto';
import { UpdateMessageDto } from '../dto/update-message.dto';
import { MessageIdParamDto } from '../dto/message-id.param.dto';
import { ListMessagesQueryDto } from '../dto/list-messages.query.dto';

@Controller('/messages')
export class MessageController {
  constructor(
    private readonly messageService: MessageService,
    private readonly results: ResponseFactory,
  ) {}

  @Get('/')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async listMessages(
    @Query() query: ListMessagesQueryDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const { items, total } = await this.messageService.listMessages(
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
  @UseGuards(JwtAuthGuard, RolesGuard)
  async getMessage(
    @Param() params: MessageIdParamDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    return this.results.data(
      await this.messageService.getMessage(ownerId, params.id),
    );
  }

  // Both decorators are required: `@Throttle` metadata alone enforces nothing
  // without `ThrottlerGuard` on the route.
  @Post('/create')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async createMessage(
    @Body() dto: CreateMessageDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.messageService.createMessage(ownerId, dto);
    return this.results.message(data, 'message.message_created');
  }

  @Post('/update')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async updateMessage(
    @Body() dto: UpdateMessageDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.messageService.updateMessage(ownerId, dto);
    return this.results.message(data, 'message.message_updated');
  }

  @Delete('/:id')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async deleteMessage(
    @Param() params: MessageIdParamDto,
    @User() user: payloadType,
  ) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.messageService.deleteMessage(ownerId, params.id);
    return this.results.message(data, 'message.message_deleted');
  }
}
