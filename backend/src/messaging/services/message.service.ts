import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateMessageDto } from '../dto/create-message.dto';
import { ListMessagesQueryDto } from '../dto/list-messages.query.dto';
import { UpdateMessageDto } from '../dto/update-message.dto';
import type { Message } from '../../generated/prisma/client';
import { toUuidOrNull } from '../../common/utils/uuid';
import { MessageRepository } from './message.repository';
import type { MessagePatch } from './message.repository';

/**
 * Title prefix of the order-status rows written to the inbox before order
 * notifications were split out (orders own those in the order feed). No new
 * row uses it; the listing hides the legacy ones instead of deleting data.
 */
export const LEGACY_ORDER_STATUS_TITLE_PREFIX = 'order status changed to';

export interface MessageResponse {
  id: string;
  title: string;
  body: string;
  kind: string;
  isRead: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

function str(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return fallback;
}

@Injectable()
export class MessageService {
  constructor(private readonly messageRepo: MessageRepository) {}

  async listMessages(ownerId: string, query: ListMessagesQueryDto) {
    const skip = (query.pageNumber - 1) * query.pageSize;
    const { messages, total } = await this.messageRepo.findByUser(ownerId, {
      kind: query.kind,
      isRead: query.isRead,
      search: query.search,
      excludeTitlePrefix: LEGACY_ORDER_STATUS_TITLE_PREFIX,
      skip,
      limit: query.pageSize,
    });
    return { items: messages.map((m) => this.toResponse(m)), total };
  }

  async getMessage(ownerId: string, id: string): Promise<MessageResponse> {
    const message = await this.requireOwnedMessage(ownerId, id);
    return this.toResponse(message);
  }

  async createMessage(
    ownerId: string,
    dto: CreateMessageDto,
  ): Promise<MessageResponse> {
    const created = await this.messageRepo.create({
      userId: ownerId,
      title: dto.title,
      body: dto.body,
      kind: dto.kind ?? 'info',
    });
    return this.toResponse(created);
  }

  async updateMessage(
    ownerId: string,
    dto: UpdateMessageDto,
  ): Promise<MessageResponse> {
    const message = await this.requireOwnedMessage(ownerId, dto.messageId);

    const patch: MessagePatch = {};
    if (dto.title !== undefined) patch.title = dto.title;
    if (dto.body !== undefined) patch.body = dto.body;
    if (dto.kind !== undefined) patch.kind = dto.kind;
    if (dto.isRead !== undefined) patch.isRead = dto.isRead;

    const updated = await this.messageRepo.updateById(
      ownerId,
      message.id,
      patch,
    );
    // The row can vanish between the ownership read and the write; that is
    // still "not found", never a stale echo.
    if (!updated) {
      throw new NotFoundException('message.message_not_found');
    }
    return this.toResponse(updated);
  }

  async deleteMessage(ownerId: string, id: string): Promise<{ id: string }> {
    const message = await this.requireOwnedMessage(ownerId, id);
    const { deletedCount } = await this.messageRepo.deleteById(
      ownerId,
      message.id,
    );
    if (deletedCount === 0) {
      throw new NotFoundException('message.message_not_found');
    }
    return { id: message.id };
  }

  private async requireOwnedMessage(
    ownerId: string,
    messageId: string,
  ): Promise<Message> {
    const message = await this.messageRepo.findById(messageId);
    // A foreign message reads as absent — 404, never 403, so one owner can
    // never confirm another owner's message exists. UUIDs are
    // case-insensitive, so compare the normalized form.
    if (!message || toUuidOrNull(message.userId) !== toUuidOrNull(ownerId)) {
      throw new NotFoundException('message.message_not_found');
    }
    return message;
  }

  private toResponse(message: Message): MessageResponse {
    return {
      id: message.id,
      title: str(message.title),
      body: str(message.body),
      kind: str(message.kind, 'info'),
      isRead: message.isRead === true,
      createdAt: message.createdAt,
      updatedAt: message.updatedAt,
    };
  }
}
