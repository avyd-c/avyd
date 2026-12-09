import { Injectable } from '@nestjs/common';
import type {
  MessageKind as PrismaMessageKind,
  Prisma,
} from '../../generated/prisma/client';
import { toUuidOrNull } from '../../common/utils/uuid';
import { PrismaService } from '../../prisma/prisma.service';

export interface MessageListFilter {
  kind?: string;
  isRead?: boolean;
  search?: string;
  /**
   * Rows whose title starts with this prefix are left out of the listing and
   * its count. The inbox is for mandatory/system notices only; order-status
   * rows written before that rule existed are hidden here instead of deleted.
   */
  excludeTitlePrefix?: string;
  skip?: number;
  limit?: number;
}

export interface NewMessage {
  userId: string;
  title: string;
  body: string;
  kind?: string;
  isRead?: boolean;
}

export interface MessagePatch {
  title?: string;
  body?: string;
  kind?: string;
  isRead?: boolean;
}

/**
 * Pure Prisma access for one message row — throws no HTTP exceptions.
 * Ownership stays in the service for reads; every write is scoped by
 * `{ id, userId }` so a foreign row can never be touched even if the
 * service-side check and the write race.
 */
@Injectable()
export class MessageRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(doc: NewMessage) {
    const data: Prisma.MessageUncheckedCreateInput = {
      userId: doc.userId,
      title: doc.title,
      body: doc.body,
      kind: (doc.kind ?? 'info') as PrismaMessageKind,
      ...(doc.isRead !== undefined ? { isRead: doc.isRead } : {}),
    };
    return this.prisma.message.create({ data });
  }

  /** A malformed id can only be absent — never a `22P02` 500. */
  async findById(id: string) {
    const messageId = toUuidOrNull(id);
    if (!messageId) return null;
    return this.prisma.message.findUnique({ where: { id: messageId } });
  }

  async findByUser(userId: string, filter: MessageListFilter = {}) {
    const where: Prisma.MessageWhereInput = { userId };
    if (filter.kind) {
      where.kind = filter.kind as PrismaMessageKind;
    }
    if (typeof filter.isRead === 'boolean') {
      where.isRead = filter.isRead;
    }
    const search = filter.search?.trim();
    if (search) {
      // `contains` is a value comparison, not a pattern: metacharacters in a
      // user's search term stay literal and cannot throw.
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { body: { contains: search, mode: 'insensitive' } },
      ];
    }
    const excludedPrefix = filter.excludeTitlePrefix?.trim();
    if (excludedPrefix) {
      // `where` keys are ANDed, so this composes with `kind`/`isRead`/`OR`.
      where.NOT = {
        title: { startsWith: excludedPrefix, mode: 'insensitive' },
      };
    }

    const skip = filter.skip ?? 0;
    const take = filter.limit ?? 20;

    const [messages, total] = await this.prisma.$transaction([
      this.prisma.message.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.message.count({ where }),
    ]);

    return { messages, total };
  }

  /**
   * Partial update scoped to the owner. Returns null when the row vanished
   * between the service's ownership read and this write, so the caller can
   * answer 404 instead of echoing a stale object.
   */
  async updateById(ownerId: string, id: string, patch: MessagePatch) {
    const messageId = toUuidOrNull(id);
    if (!messageId) return null;

    const data: Prisma.MessageUpdateManyMutationInput = {};
    if (patch.title !== undefined) data.title = patch.title;
    if (patch.body !== undefined) data.body = patch.body;
    if (patch.kind !== undefined) {
      data.kind = patch.kind as PrismaMessageKind;
    }
    if (patch.isRead !== undefined) data.isRead = patch.isRead;

    // An all-optional DTO can legitimately arrive with only `messageId`.
    // Reading the row back keeps that request a no-op instead of an empty
    // `UPDATE`, and still honours the ownership scope.
    if (Object.keys(data).length === 0) {
      return this.prisma.message.findFirst({
        where: { id: messageId, userId: ownerId },
      });
    }

    const updated = await this.prisma.message.updateMany({
      where: { id: messageId, userId: ownerId },
      data,
    });
    if (updated.count === 0) return null;

    return this.prisma.message.findFirst({
      where: { id: messageId, userId: ownerId },
    });
  }

  /** `deleteMany` keeps the old "already gone is not an error" behaviour. */
  async deleteById(
    ownerId: string,
    id: string,
  ): Promise<{ deletedCount: number }> {
    const messageId = toUuidOrNull(id);
    if (!messageId) return { deletedCount: 0 };
    const deleted = await this.prisma.message.deleteMany({
      where: { id: messageId, userId: ownerId },
    });
    return { deletedCount: deleted.count };
  }
}
