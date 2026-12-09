import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MenuRepository } from '../../menu/services/menu.repository';
import { CreatePublicComplaintDto } from '../dto/create-public-complaint.dto';
import { ListComplaintsDto } from '../dto/list-complaints.dto';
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
  createdAt: Date;
  updatedAt: Date;
}

@Injectable()
export class ComplaintService {
  constructor(
    private readonly complaintRepo: ComplaintRepository,
    private readonly menuRepo: MenuRepository,
  ) {}

  // ------------------------------------------------------------ public flow

  async createPublicComplaint(
    dto: CreatePublicComplaintDto,
  ): Promise<ComplaintResponse> {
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
    const created = await this.complaintRepo.create({
      userId: menu.userId,
      slug: menu.slug,
      type: dto.type,
      status: 'new',
      text: dto.text,
      contact: dto.contact ?? '',
      reply: '',
      orderId,
    });
    return this.toResponse(created);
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
        ...(reply !== '' ? { reply } : {}),
      },
    );
    // The row can vanish between the ownership read and the write; that is
    // still "not found", never a stale echo.
    if (!updated) {
      throw new NotFoundException('complaint.complaint_not_found');
    }
    return this.toResponse(updated);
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
