import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ComplaintService } from './complaint.service';

const ownerId = randomUUID();
const otherOwnerId = randomUUID();

function setup() {
  const complaintRepository = {
    create: jest.fn(),
    findOwnedById: jest.fn(),
    findByUser: jest.fn(),
    updateOwned: jest.fn(),
    findOwnedOrderId: jest.fn(),
  };
  const menuRepository = {
    findMenuBySlug: jest.fn(),
  };
  const service = new ComplaintService(
    complaintRepository as never,
    menuRepository as never,
  );
  return { service, complaintRepository, menuRepository };
}

function publicMenu() {
  return {
    id: randomUUID(),
    slug: 'lunch-menu',
    userId: ownerId,
  };
}

/** A stored complaint row, shaped like the Prisma result. */
function complaintRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    userId: ownerId,
    slug: 'lunch-menu',
    type: 'food_quality',
    status: 'new',
    text: 'غذای من سرد بود و قابل خوردن نبود',
    contact: '',
    reply: '',
    orderId: null,
    createdAt: new Date('2026-01-10T10:00:00Z'),
    updatedAt: new Date('2026-01-10T10:00:00Z'),
    ...overrides,
  };
}

function publicDto(overrides: Record<string, unknown> = {}) {
  return {
    slug: 'lunch-menu',
    type: 'food_quality',
    text: 'غذای من سرد بود و قابل خوردن نبود',
    ...overrides,
  } as never;
}

describe('ComplaintService', () => {
  describe('createPublicComplaint', () => {
    it('creates a complaint owned by the menu owner without signing in', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.complaintRepository.create.mockImplementation(
        (doc: Record<string, unknown>) => complaintRow(doc),
      );

      const result = await ctx.service.createPublicComplaint(publicDto());

      expect(ctx.menuRepository.findMenuBySlug).toHaveBeenCalledWith(
        'lunch-menu',
      );
      expect(ctx.complaintRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: ownerId,
          slug: 'lunch-menu',
          type: 'food_quality',
          status: 'new',
          reply: '',
        }),
      );
      expect(result).toMatchObject({ type: 'food_quality', status: 'new' });
      // The owner id never reaches the wire.
      expect(result).not.toHaveProperty('userId');
    });

    it('defaults contact to an empty string and orderId to null when absent', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.complaintRepository.create.mockImplementation(
        (doc: Record<string, unknown>) => complaintRow(doc),
      );

      const result = await ctx.service.createPublicComplaint(publicDto());

      expect(ctx.complaintRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ contact: '', orderId: null }),
      );
      expect(result).toMatchObject({ contact: '', orderId: null });
    });

    it('keeps the caller contact and order reference when given', async () => {
      const ctx = setup();
      const menu = publicMenu();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(menu);
      ctx.complaintRepository.create.mockImplementation(
        (doc: Record<string, unknown>) => complaintRow(doc),
      );
      const orderId = randomUUID();
      ctx.complaintRepository.findOwnedOrderId.mockResolvedValue(orderId);

      const result = await ctx.service.createPublicComplaint(
        publicDto({ contact: '09123456789', orderId }),
      );

      // Proved against the menu owner, never the request body's word.
      expect(ctx.complaintRepository.findOwnedOrderId).toHaveBeenCalledWith(
        menu.userId,
        orderId,
      );
      expect(ctx.complaintRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({ contact: '09123456789', orderId }),
      );
      expect(result.contact).toBe('09123456789');
      expect(result.orderId).toBe(orderId);
    });

    it('reports an order the menu owner does not hold as not found rather than writing it', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.complaintRepository.findOwnedOrderId.mockResolvedValue(null);

      const failure = ctx.service.createPublicComplaint(
        publicDto({ orderId: randomUUID() }),
      );

      // The column is a foreign key: a dangling id must never reach the insert,
      // and the answer is the order module's own missing-row key — never a 500
      // and never a 403 (a foreign order reads exactly like an absent one).
      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('order.order_not_found');
      expect(ctx.complaintRepository.create).not.toHaveBeenCalled();
    });

    it('rejects unknown slugs with the menu key', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(null);

      const failure = ctx.service.createPublicComplaint(publicDto());

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('menu.menu_not_found');
      expect(ctx.complaintRepository.create).not.toHaveBeenCalled();
    });
  });

  describe('listComplaints', () => {
    it('returns only the owner page with pagination meta', async () => {
      const ctx = setup();
      ctx.complaintRepository.findByUser.mockResolvedValue({
        complaints: [complaintRow()],
        total: 1,
      });

      const { items, total } = await ctx.service.listComplaints(ownerId, {
        pageNumber: 1,
        pageSize: 20,
      } as never);

      expect(ctx.complaintRepository.findByUser).toHaveBeenCalledWith(ownerId, {
        status: undefined,
        type: undefined,
        search: undefined,
        skip: 0,
        limit: 20,
      });
      expect(total).toBe(1);
      expect(items).toHaveLength(1);
      expect(items[0]).not.toHaveProperty('userId');
    });

    it('forwards status, type, search and paging to the repository', async () => {
      const ctx = setup();
      ctx.complaintRepository.findByUser.mockResolvedValue({
        complaints: [],
        total: 0,
      });

      await ctx.service.listComplaints(ownerId, {
        pageNumber: 2,
        pageSize: 5,
        status: 'in_review',
        type: 'service',
        search: 'سرد',
      } as never);

      expect(ctx.complaintRepository.findByUser).toHaveBeenCalledWith(ownerId, {
        status: 'in_review',
        type: 'service',
        search: 'سرد',
        skip: 5,
        limit: 5,
      });
    });

    it('exposes a fixed response key set (the owner id stays private)', async () => {
      const ctx = setup();
      ctx.complaintRepository.findByUser.mockResolvedValue({
        complaints: [complaintRow()],
        total: 1,
      });

      const { items } = await ctx.service.listComplaints(ownerId, {
        pageNumber: 1,
        pageSize: 20,
      } as never);

      expect(Object.keys(items[0]).sort()).toEqual([
        'contact',
        'createdAt',
        'id',
        'orderId',
        'reply',
        'slug',
        'status',
        'text',
        'type',
        'updatedAt',
      ]);
    });
  });

  describe('getComplaintDetail', () => {
    it('returns an owned complaint', async () => {
      const ctx = setup();
      ctx.complaintRepository.findOwnedById.mockResolvedValue(complaintRow());

      const result = await ctx.service.getComplaintDetail(ownerId, 'c-id');

      // Ownership is part of the read, never a check after it.
      expect(ctx.complaintRepository.findOwnedById).toHaveBeenCalledWith(
        ownerId,
        'c-id',
      );
      expect(result).toMatchObject({ status: 'new', slug: 'lunch-menu' });
      expect(result).not.toHaveProperty('userId');
    });

    it('reports a missing complaint as not-found', async () => {
      const ctx = setup();
      ctx.complaintRepository.findOwnedById.mockResolvedValue(null);

      const failure = ctx.service.getComplaintDetail(ownerId, 'c-id');

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('complaint.complaint_not_found');
    });

    it('reports a foreign complaint as absent, never as forbidden', async () => {
      const ctx = setup();
      ctx.complaintRepository.findOwnedById.mockResolvedValue(null);

      const failure = ctx.service.getComplaintDetail(otherOwnerId, 'c-id');

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('complaint.complaint_not_found');
      await expect(failure).rejects.not.toBeInstanceOf(ForbiddenException);
      // A foreign read changes nothing.
      expect(ctx.complaintRepository.updateOwned).not.toHaveBeenCalled();
    });
  });

  describe('updateComplaint', () => {
    it('advances new -> in_review and persists the reply', async () => {
      const ctx = setup();
      const row = complaintRow();
      ctx.complaintRepository.findOwnedById.mockResolvedValue(row);
      ctx.complaintRepository.updateOwned.mockResolvedValue({
        ...row,
        status: 'in_review',
        reply: 'در حال بررسی است',
      });

      const result = await ctx.service.updateComplaint(ownerId, {
        complaintId: 'c-id',
        status: 'in_review',
        reply: 'در حال بررسی است',
      } as never);

      expect(ctx.complaintRepository.updateOwned).toHaveBeenCalledWith(
        ownerId,
        row.id,
        { status: 'in_review', reply: 'در حال بررسی است' },
      );
      expect(result).toMatchObject({
        status: 'in_review',
        reply: 'در حال بررسی است',
      });
      expect(result).not.toHaveProperty('userId');
    });

    it('resolves an in_review complaint', async () => {
      const ctx = setup();
      const row = complaintRow({ status: 'in_review' });
      ctx.complaintRepository.findOwnedById.mockResolvedValue(row);
      ctx.complaintRepository.updateOwned.mockResolvedValue({
        ...row,
        status: 'resolved',
      });

      await ctx.service.updateComplaint(ownerId, {
        complaintId: 'c-id',
        status: 'resolved',
      } as never);

      expect(ctx.complaintRepository.updateOwned).toHaveBeenCalledWith(
        ownerId,
        row.id,
        { status: 'resolved' },
      );
    });

    it('rejects an in_review complaint', async () => {
      const ctx = setup();
      const row = complaintRow({ status: 'in_review' });
      ctx.complaintRepository.findOwnedById.mockResolvedValue(row);
      ctx.complaintRepository.updateOwned.mockResolvedValue({
        ...row,
        status: 'rejected',
      });

      await ctx.service.updateComplaint(ownerId, {
        complaintId: 'c-id',
        status: 'rejected',
      } as never);

      expect(ctx.complaintRepository.updateOwned).toHaveBeenCalledWith(
        ownerId,
        row.id,
        { status: 'rejected' },
      );
    });

    it('adds a reply without changing the status', async () => {
      const ctx = setup();
      const row = complaintRow({ status: 'resolved' });
      ctx.complaintRepository.findOwnedById.mockResolvedValue(row);
      ctx.complaintRepository.updateOwned.mockResolvedValue({
        ...row,
        reply: 'پاسخ نهایی',
      });

      const result = await ctx.service.updateComplaint(ownerId, {
        complaintId: 'c-id',
        reply: 'پاسخ نهایی',
      } as never);

      // The exact patch: an echoed status is left out, not written back.
      expect(ctx.complaintRepository.updateOwned).toHaveBeenCalledWith(
        ownerId,
        row.id,
        { reply: 'پاسخ نهایی' },
      );
      expect(result.reply).toBe('پاسخ نهایی');
    });

    it('treats an echoed status as a no-op and still applies the reply', async () => {
      const ctx = setup();
      const row = complaintRow({ status: 'new' });
      ctx.complaintRepository.findOwnedById.mockResolvedValue(row);
      ctx.complaintRepository.updateOwned.mockResolvedValue({
        ...row,
        reply: 'ثبت شد',
      });

      await ctx.service.updateComplaint(ownerId, {
        complaintId: 'c-id',
        status: 'new',
        reply: 'ثبت شد',
      } as never);

      expect(ctx.complaintRepository.updateOwned).toHaveBeenCalledWith(
        ownerId,
        row.id,
        { reply: 'ثبت شد' },
      );
    });

    it('writes nothing when the status is echoed and no reply is given', async () => {
      const ctx = setup();
      const row = complaintRow({ status: 'new' });
      ctx.complaintRepository.findOwnedById.mockResolvedValue(row);
      ctx.complaintRepository.updateOwned.mockResolvedValue(row);

      await ctx.service.updateComplaint(ownerId, {
        complaintId: 'c-id',
        status: 'new',
      } as never);

      // An empty patch is a read-back in the repository, not a write.
      expect(ctx.complaintRepository.updateOwned).toHaveBeenCalledWith(
        ownerId,
        row.id,
        {},
      );
    });

    it('rejects an update with neither status nor reply', async () => {
      const ctx = setup();
      ctx.complaintRepository.findOwnedById.mockResolvedValue(complaintRow());

      const failure = ctx.service.updateComplaint(ownerId, {
        complaintId: 'c-id',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow('complaint.nothing_to_update');
      expect(ctx.complaintRepository.updateOwned).not.toHaveBeenCalled();
    });

    it('treats a blank reply as absent for the nothing_to_update rule', async () => {
      const ctx = setup();
      ctx.complaintRepository.findOwnedById.mockResolvedValue(complaintRow());

      const failure = ctx.service.updateComplaint(ownerId, {
        complaintId: 'c-id',
        reply: '   ',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow('complaint.nothing_to_update');
      expect(ctx.complaintRepository.updateOwned).not.toHaveBeenCalled();
    });

    it('rejects skipping the review step (new -> resolved)', async () => {
      const ctx = setup();
      ctx.complaintRepository.findOwnedById.mockResolvedValue(
        complaintRow({ status: 'new' }),
      );

      const failure = ctx.service.updateComplaint(ownerId, {
        complaintId: 'c-id',
        status: 'resolved',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow(
        'complaint.invalid_status_transition',
      );
      // Nothing is written on an illegal move.
      expect(ctx.complaintRepository.updateOwned).not.toHaveBeenCalled();
    });

    it('rejects reopening a terminal complaint (resolved -> in_review)', async () => {
      const ctx = setup();
      ctx.complaintRepository.findOwnedById.mockResolvedValue(
        complaintRow({ status: 'resolved' }),
      );

      const failure = ctx.service.updateComplaint(ownerId, {
        complaintId: 'c-id',
        status: 'in_review',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow(
        'complaint.invalid_status_transition',
      );
      expect(ctx.complaintRepository.updateOwned).not.toHaveBeenCalled();
    });

    it('reports a missing complaint as not-found without writing', async () => {
      const ctx = setup();
      ctx.complaintRepository.findOwnedById.mockResolvedValue(null);

      const failure = ctx.service.updateComplaint(ownerId, {
        complaintId: 'c-id',
        status: 'in_review',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('complaint.complaint_not_found');
      expect(ctx.complaintRepository.updateOwned).not.toHaveBeenCalled();
    });

    it('reports a foreign complaint as absent, never as forbidden', async () => {
      const ctx = setup();
      ctx.complaintRepository.findOwnedById.mockResolvedValue(null);

      // `new -> in_review` is a legal move, so only the ownership gate can
      // reject here — and nothing may be written.
      const failure = ctx.service.updateComplaint(otherOwnerId, {
        complaintId: 'c-id',
        status: 'in_review',
        reply: 'تلاش نفوذ',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('complaint.complaint_not_found');
      await expect(failure).rejects.not.toBeInstanceOf(ForbiddenException);
      expect(ctx.complaintRepository.updateOwned).not.toHaveBeenCalled();
    });
  });
});
