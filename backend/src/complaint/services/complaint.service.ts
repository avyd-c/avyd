import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { I18nService } from 'nestjs-i18n';
import { MenuRepository } from '../../menu/services/menu.repository';
import { MessagingService } from '../../messaging/messaging.service';
import { CreatePublicComplaintDto } from '../dto/create-public-complaint.dto';
import { ListComplaintsDto } from '../dto/list-complaints.dto';
import { NotifyComplaintDto } from '../dto/notify-complaint.dto';
import { UpdateComplaintDto } from '../dto/update-complaint.dto';
import { isValidComplaintTransition } from '../complaint-status';
import { ComplaintRepository } from './complaint.repository';

/**
 * Complaint as the owner sees it. The tenant `userId` never reaches the
 * wire; `contact` and `reply` are `''` until set, `orderId` is `null` until
 * the customer names an order they really placed.
 */
export interface ComplaintResponse {
  id: string;
  type: string;
  status: string;
  text: string;
  contact: string;
  reply: string;
  orderId: string | null;
  slug: string;
  createdAt: unknown;
  updatedAt: unknown;
}

/** A stored complaint, as far as the response mapper reads it. */
interface StoredComplaint {
  id: string;
  type: string;
  status: string;
  text: string;
  contact: string;
  reply: string;
  orderId: string | null;
  slug: string;
  repliedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * The public read page. Deliberately narrow: no id, owner, contact, slug,
 * order reference, original text, token or hash ever leaves through it.
 */
export interface PublicComplaintResponse {
  status: string;
  reply: string;
  repliedAt: string | null;
  createdAt: string;
}

/** Outcome of the owner's explicit "notify customer" action. */
export interface ComplaintNotifyResponse {
  complaintId: string;
  channel: 'sms' | 'email';
  notified: boolean;
}

/** 32 random bytes as 64 lowercase hex chars: 256 bits, server-generated only. */
function generateLookupToken(): string {
  return randomBytes(32).toString('hex');
}

/** The only form of the token the database ever sees. */
function hashLookupToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

const EMAIL_CONTACT = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE_CONTACT = /^\+?\d{10,15}$/;

/**
 * Persian (۰-۹) and Arabic-Indic (٠-٩) digits to Latin, and the separators a
 * human types in a phone number removed. Anything else is left alone: a value
 * that still fails the phone pattern is not a phone number.
 */
function normalizePhone(contact: string): string {
  return contact
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\s\-().]/g, '');
}

/**
 * The channel the stored contact supports. The owner never picks it, and an
 * empty (or unusable) contact means no channel at all — that is the customer's
 * only opt-out signal and nothing is ever sent without one.
 */
function contactChannel(
  contact: string,
): { channel: 'sms' | 'email'; to: string } | null {
  const trimmed = contact.trim();
  if (EMAIL_CONTACT.test(trimmed)) {
    return { channel: 'email', to: trimmed };
  }
  const digits = normalizePhone(trimmed);
  if (PHONE_CONTACT.test(digits)) {
    return { channel: 'sms', to: digits };
  }
  return null;
}

@Injectable()
export class ComplaintService {
  private readonly logger = new Logger(ComplaintService.name);

  constructor(
    private readonly complaintRepo: ComplaintRepository,
    private readonly menuRepo: MenuRepository,
    private readonly messaging: MessagingService,
    private readonly i18n: I18nService,
  ) {}

  // ------------------------------------------------------------ public flow

  async createPublicComplaint(
    dto: CreatePublicComplaintDto,
  ): Promise<ComplaintResponse & { lookupToken: string }> {
    const menu = await this.menuRepo.findMenuBySlug(dto.slug);
    if (!menu) {
      throw new NotFoundException('menu.menu_not_found');
    }
    // No signed-in customer on this path: the complaint belongs to the menu
    // owner, resolved from the slug — never from the body. The stored slug is
    // the menu's canonical one, not the raw input.
    //
    // The optional order reference is re-proven against the same owner. The
    // column is a foreign key, so a missing or foreign id can never be stored;
    // the request answers with the order module's own 404 key instead of the
    // 500 a dangling reference would raise, and never confirms whose order it
    // is (a foreign row and an absent row are the same answer).
    const orderId = dto.orderId
      ? await this.complaintRepo.findOwnedOrderId(menu.userId, dto.orderId)
      : null;
    if (dto.orderId && !orderId) {
      throw new NotFoundException('order.order_not_found');
    }
    // The token is generated here, never accepted from the body, and only its
    // sha256 is persisted. The raw value is returned to the customer once, in
    // this response, and cannot be recovered from the stored row afterwards.
    const lookupToken = generateLookupToken();
    const created = await this.complaintRepo.create({
      userId: menu.userId,
      slug: menu.slug,
      type: dto.type,
      status: 'new',
      text: dto.text,
      contact: dto.contact ?? '',
      reply: '',
      orderId,
      lookupTokenHash: hashLookupToken(lookupToken),
    });
    return { ...this.toResponse(created), lookupToken };
  }

  /**
   * Public status page. The token is the whole credential: it is hashed and
   * looked up as the unique key, so there is no id to swap for another
   * tenant's complaint. Unknown, malformed and foreign all read as one 404.
   */
  async getPublicComplaint(token: string): Promise<PublicComplaintResponse> {
    const complaint = await this.complaintRepo.findByLookupTokenHash(
      hashLookupToken(token),
    );
    if (!complaint) {
      throw new NotFoundException('complaint.complaint_not_found');
    }
    return {
      status: complaint.status,
      reply: complaint.reply ?? '',
      // A legacy reply may predate the column: `reply` says it was answered,
      // but no timestamp is invented for it.
      repliedAt: complaint.repliedAt ? complaint.repliedAt.toISOString() : null,
      createdAt: complaint.createdAt.toISOString(),
    };
  }

  // ------------------------------------------------------------ owner flows

  async listComplaints(
    ownerId: string,
    query: ListComplaintsDto,
  ): Promise<{ items: ComplaintResponse[]; total: number }> {
    const skip = (query.pageNumber - 1) * query.pageSize;
    const { complaints, total } = await this.complaintRepo.findByUser(ownerId, {
      status: query.status,
      type: query.type,
      search: query.search,
      skip,
      limit: query.pageSize,
    });
    return { items: complaints.map((row) => this.toResponse(row)), total };
  }

  async getComplaintDetail(
    ownerId: string,
    id: string,
  ): Promise<ComplaintResponse> {
    const complaint = await this.complaintRepo.findOwnedById(ownerId, id);
    // A foreign complaint reads as absent — 404, never 403.
    if (!complaint) {
      throw new NotFoundException('complaint.complaint_not_found');
    }
    return this.toResponse(complaint);
  }

  async updateComplaint(
    ownerId: string,
    dto: UpdateComplaintDto,
  ): Promise<ComplaintResponse> {
    const complaint = await this.complaintRepo.findOwnedById(
      ownerId,
      dto.complaintId,
    );
    if (!complaint) {
      throw new NotFoundException('complaint.complaint_not_found');
    }
    // The pipe trims, but the rule lives here so a direct service call with
    // a blank reply is still "nothing".
    const reply = dto.reply?.trim() ?? '';
    if (dto.status === undefined && reply === '') {
      throw new BadRequestException('complaint.nothing_to_update');
    }
    // An echoed status is a no-op (the reply may still land); only a real
    // move must clear the machine.
    let status: string | undefined;
    if (dto.status !== undefined && dto.status !== complaint.status) {
      if (!isValidComplaintTransition(complaint.status, dto.status)) {
        throw new BadRequestException('complaint.invalid_status_transition');
      }
      status = dto.status;
    }

    const updated = await this.complaintRepo.updateOwned(
      ownerId,
      complaint.id,
      {
        ...(status !== undefined ? { status } : {}),
        // The timestamp rides the same write as the reply it describes; a
        // status-only write leaves an earlier answer timestamp untouched.
        ...(reply !== '' ? { reply, repliedAt: new Date() } : {}),
      },
    );
    // The row can vanish between the ownership read and the write; that is
    // still "not found", never a stale echo.
    if (!updated) {
      throw new NotFoundException('complaint.complaint_not_found');
    }
    return this.toResponse(updated);
  }

  /**
   * Owner-initiated notification of the stored reply.
   *
   * Nothing here writes: the reply is already saved, so a delivery failure is
   * reported as `notified: false` (HTTP 200) and the owner can retry, never a
   * 500 that would make a saved answer look lost. The channel is derived from
   * the stored contact; an empty contact is the customer's opt-out and no
   * message is sent without a usable one.
   */
  async notifyComplaint(
    ownerId: string,
    dto: NotifyComplaintDto,
  ): Promise<ComplaintNotifyResponse> {
    const complaint = await this.complaintRepo.findOwnedById(
      ownerId,
      dto.complaintId,
    );
    // Missing and foreign are the same answer: 404, never 403.
    if (!complaint) {
      throw new NotFoundException('complaint.complaint_not_found');
    }

    // `reply` is the has-reply source of truth; a legacy answer has no
    // repliedAt and must still be notifiable.
    const reply = complaint.reply?.trim() ?? '';
    if (reply === '') {
      throw new BadRequestException('complaint.complaint_no_reply_to_notify');
    }

    const target = contactChannel(complaint.contact ?? '');
    if (!target) {
      throw new BadRequestException('complaint.complaint_no_contact_channel');
    }

    let notified = false;
    try {
      const result = await this.messaging.send({
        // The promotion strategy is the only generic title/body strategy;
        // order wording would be wrong for a reply and no new one is added.
        kind: 'promotion',
        channel: target.channel,
        address: { to: target.to },
        payload: {
          title: this.i18n.t('complaint.complaint_notification_title'),
          body: complaint.reply,
        },
        // One explicit owner call sends once; a retry is a new call, so the
        // key documents intent rather than enabling a background retry.
        idempotencyKey: `complaint-reply:${complaint.id}`,
      });
      notified = result?.success === true;
    } catch (error) {
      // A missing strategy/adapter throws; the saved reply must survive that,
      // but the ops problem is still worth a log line.
      this.logger.warn(`complaint notification failed: ${String(error)}`);
      notified = false;
    }

    return { complaintId: complaint.id, channel: target.channel, notified };
  }

  private toResponse(row: StoredComplaint): ComplaintResponse {
    return {
      id: row.id,
      type: row.type,
      status: row.status,
      text: row.text,
      contact: row.contact ?? '',
      reply: row.reply ?? '',
      orderId: row.orderId ?? null,
      slug: row.slug,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
