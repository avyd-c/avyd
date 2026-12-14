import { Injectable } from '@nestjs/common';
import type {
  ComplaintStatus as PrismaComplaintStatus,
  ComplaintType as PrismaComplaintType,
  Prisma,
} from '../../generated/prisma/client';
import { toUuidOrNull } from '../../common/utils/uuid';
import { PrismaService } from '../../prisma/prisma.service';

export interface ComplaintListFilter {
  status?: string;
  type?: string;
  search?: string;
  skip?: number;
  limit?: number;
}

/** Everything the complaint write owns; `userId` is always the menu owner. */
export interface NewComplaint {
  userId: string;
  slug: string;
  type: string;
  status?: string;
  text: string;
  contact?: string;
  reply?: string;
  orderId?: string | null;
  /**
   * sha256 hex of the one-time lookup token. The repository only ever sees the
   * hash: the raw token lives in the service's return value for exactly one
   * response and is never persisted.
   */
  lookupTokenHash: string;
}

/** The moderation fields an owner may move. */
export interface ComplaintPatch {
  status?: string;
  reply?: string;
  /** Written in the same update as a non-empty reply. */
  repliedAt?: Date;
}

/**
 * The public status page's row.
 *
 * Narrow on purpose: the page may only expose the status, the reply and its
 * timestamps, so this type itself keeps the tenant, contact, text and token
 * out of reach of the mapper.
 */
export interface ComplaintPublicRow {
  status: string;
  reply: string;
  repliedAt: Date | null;
  createdAt: Date;
}

/**
 * Pure Prisma access for complaint rows — throws no HTTP exceptions.
 * Ownership is part of every read and every write, so another owner's row can
 * never be read, updated or counted even if a caller forgets to check.
 */
@Injectable()
export class ComplaintRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(doc: NewComplaint) {
    const data: Prisma.ComplaintUncheckedCreateInput = {
      userId: doc.userId,
      slug: doc.slug,
      type: doc.type as PrismaComplaintType,
      status: (doc.status ?? 'new') as PrismaComplaintStatus,
      text: doc.text,
      contact: doc.contact ?? '',
      reply: doc.reply ?? '',
      lookupTokenHash: doc.lookupTokenHash,
      // `orderId` is a real foreign key: an absent reference is no key at
      // all, never a dangling id PostgreSQL would reject.
      ...(doc.orderId ? { orderId: doc.orderId } : {}),
    };
    return this.prisma.complaint.create({ data });
  }

  /** A malformed id can only be absent — never a `22P02` 500. */
  async findOwnedById(userId: string, id: string) {
    const complaintId = toUuidOrNull(id);
    const uid = toUuidOrNull(userId);
    if (!complaintId || !uid) return null;
    return this.prisma.complaint.findFirst({
      where: { id: complaintId, userId: uid },
    });
  }

  /**
   * Public read by the hashed one-time token.
   *
   * The raw token never reaches the database, and the public route carries no
   * client-supplied id at all: the hash is the only key, so one token cannot
   * address another tenant's complaint even if a caller tries.
   */
  async findByLookupTokenHash(
    hash: string,
  ): Promise<ComplaintPublicRow | null> {
    if (!hash) return null;
    return this.prisma.complaint.findUnique({
      where: { lookupTokenHash: hash },
      // The public page may only ever read these four columns: the tenant,
      // contact, text and token hash never leave the database on this path.
      select: { status: true, reply: true, repliedAt: true, createdAt: true },
    });
  }

  async findByUser(userId: string, filter: ComplaintListFilter = {}) {
    const where: Prisma.ComplaintWhereInput = { userId };
    if (filter.status) {
      where.status = filter.status as PrismaComplaintStatus;
    }
    if (filter.type) {
      where.type = filter.type as PrismaComplaintType;
    }
    const search = filter.search?.trim();
    if (search) {
      // `contains` is a value comparison, not a pattern: metacharacters in a
      // customer's search term stay literal and cannot throw.
      where.OR = [
        { text: { contains: search, mode: 'insensitive' } },
        { contact: { contains: search, mode: 'insensitive' } },
        { slug: { contains: search, mode: 'insensitive' } },
      ];
    }

    const skip = filter.skip ?? 0;
    const take = filter.limit ?? 20;

    const [complaints, total] = await this.prisma.$transaction([
      this.prisma.complaint.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      this.prisma.complaint.count({ where }),
    ]);

    return { complaints, total };
  }

  /**
   * Owner-scoped moderation write. Returns the stored row, or null when the
   * complaint is missing or belongs to somebody else — the same answer, so a
   * foreign id can never confirm its own existence.
   */
  async updateOwned(userId: string, id: string, patch: ComplaintPatch) {
    const complaintId = toUuidOrNull(id);
    const uid = toUuidOrNull(userId);
    if (!complaintId || !uid) return null;

    const data: Prisma.ComplaintUpdateManyMutationInput = {};
    if (patch.status !== undefined) {
      data.status = patch.status as PrismaComplaintStatus;
    }
    if (patch.reply !== undefined) {
      data.reply = patch.reply;
    }
    // The caller pairs this with a non-empty reply; a status-only write leaves
    // the original answer timestamp untouched.
    if (patch.repliedAt !== undefined) {
      data.repliedAt = patch.repliedAt;
    }

    // An echoed status is a no-op and the reply may still be absent: reading
    // the row back keeps that request a read instead of an empty `UPDATE`.
    if (Object.keys(data).length === 0) {
      return this.prisma.complaint.findFirst({
        where: { id: complaintId, userId: uid },
      });
    }

    const updated = await this.prisma.complaint.updateMany({
      where: { id: complaintId, userId: uid },
      data,
    });
    if (updated.count === 0) return null;

    return this.prisma.complaint.findFirst({
      where: { id: complaintId, userId: uid },
    });
  }

  /**
   * The order id when this owner really has that order, otherwise null.
   *
   * The complaint form lets a customer name the order they are complaining
   * about, but the column is a foreign key: a missing or foreign id must not
   * reach the insert, where it would surface as a 500. The service turns this
   * null into the order module's own 404 key.
   */
  async findOwnedOrderId(
    userId: string,
    orderId: string,
  ): Promise<string | null> {
    const id = toUuidOrNull(orderId);
    const uid = toUuidOrNull(userId);
    if (!id || !uid) return null;
    const order = await this.prisma.order.findFirst({
      where: { id, userId: uid },
      select: { id: true },
    });
    return order?.id ?? null;
  }
}
