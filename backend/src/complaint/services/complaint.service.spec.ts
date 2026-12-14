import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { ComplaintService } from './complaint.service';

const ownerId = randomUUID();
const otherOwnerId = randomUUID();

/** What the service must store instead of the raw token. */
const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

/** `expect.any` is `any`; this keeps it assignable without an unsafe cast. */
const anyValue = (type: unknown): unknown => expect.any(type);

function setup() {
  const complaintRepository = {
    create: jest.fn(),
    findOwnedById: jest.fn(),
    findByLookupTokenHash: jest.fn(),
    findByUser: jest.fn(),
    updateOwned: jest.fn(),
    findOwnedOrderId: jest.fn(),
  };
  const menuRepository = {
    findMenuBySlug: jest.fn(),
  };
  const messaging = { send: jest.fn() };
  const i18n = { t: jest.fn((key: string) => key) };
  const service = new ComplaintService(
    complaintRepository as never,
    menuRepository as never,
    messaging as never,
    i18n as never,
  );
  return { service, complaintRepository, menuRepository, messaging, i18n };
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
    lookupTokenHash: null,
    repliedAt: null,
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

    it('returns a 256-bit token once and stores only its sha256 hash', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.complaintRepository.create.mockImplementation(
        (doc: Record<string, unknown>) => complaintRow(doc),
      );

      const result = await ctx.service.createPublicComplaint(publicDto());

      // 32 random bytes as lowercase hex: 64 chars, never a UUID or a slug.
      expect(result.lookupToken).toMatch(/^[0-9a-f]{64}$/);
      expect(ctx.complaintRepository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          lookupTokenHash: sha256(result.lookupToken),
        }),
      );
      const stored = (
        ctx.complaintRepository.create.mock.calls[0] as unknown as unknown[]
      )[0] as Record<string, unknown>;
      // The raw token is returned, never persisted.
      expect(stored).not.toHaveProperty('lookupToken');
      expect(stored.lookupTokenHash).not.toBe(result.lookupToken);
    });

    it('generates a different token for every submission', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.complaintRepository.create.mockImplementation(
        (doc: Record<string, unknown>) => complaintRow(doc),
      );

      const first = await ctx.service.createPublicComplaint(publicDto());
      const second = await ctx.service.createPublicComplaint(publicDto());

      expect(first.lookupToken).not.toBe(second.lookupToken);
    });

    it('never trusts a client-supplied token or hash', async () => {
      const ctx = setup();
      ctx.menuRepository.findMenuBySlug.mockResolvedValue(publicMenu());
      ctx.complaintRepository.create.mockImplementation(
        (doc: Record<string, unknown>) => complaintRow(doc),
      );
      const forged = 'a'.repeat(64);

      // The global pipe rejects these fields on the real route; the service
      // must also never read them if a direct caller slips them in.
      const result = await ctx.service.createPublicComplaint(
        publicDto({ lookupToken: forged, lookupTokenHash: forged }),
      );

      const stored = (
        ctx.complaintRepository.create.mock.calls[0] as unknown as unknown[]
      )[0] as Record<string, unknown>;
      expect(result.lookupToken).not.toBe(forged);
      expect(stored.lookupTokenHash).toBe(sha256(result.lookupToken));
      expect(stored.lookupTokenHash).not.toBe(forged);
    });
  });

  describe('getPublicComplaint', () => {
    it('hashes the presented token and looks it up as the unique key, never by id', async () => {
      const ctx = setup();
      ctx.complaintRepository.findByLookupTokenHash.mockResolvedValue(
        complaintRow({ status: 'in_review' }),
      );
      const lookup = ctx.complaintRepository.findByLookupTokenHash;

      const result = await ctx.service.getPublicComplaint('abc123');

      expect(lookup).toHaveBeenCalledWith(sha256('abc123'));
      // The route carries no id, so no id-shaped read may happen at all.
      expect(ctx.complaintRepository.findOwnedById).not.toHaveBeenCalled();
      expect(result.status).toBe('in_review');
    });

    it('answers 200 with an empty reply before the owner answers', async () => {
      const ctx = setup();
      ctx.complaintRepository.findByLookupTokenHash.mockResolvedValue(
        complaintRow({ status: 'new', reply: '', repliedAt: null }),
      );

      const result = await ctx.service.getPublicComplaint('abc123');

      expect(result).toMatchObject({
        status: 'new',
        reply: '',
        repliedAt: null,
      });
      expect(typeof result.createdAt).toBe('string');
    });

    it('returns only the public fields (no tenant, contact, text or token)', async () => {
      const ctx = setup();
      ctx.complaintRepository.findByLookupTokenHash.mockResolvedValue(
        complaintRow({
          contact: 'customer@example.com',
          lookupTokenHash: 'b'.repeat(64),
        }),
      );

      const result = await ctx.service.getPublicComplaint('abc123');

      expect(Object.keys(result).sort()).toEqual([
        'createdAt',
        'repliedAt',
        'reply',
        'status',
      ]);
      for (const hidden of [
        'id',
        'userId',
        'contact',
        'slug',
        'orderId',
        'text',
        'lookupToken',
        'lookupTokenHash',
      ]) {
        expect(result).not.toHaveProperty(hidden);
      }
    });

    it('serialises the reply time as ISO UTC', async () => {
      const ctx = setup();
      ctx.complaintRepository.findByLookupTokenHash.mockResolvedValue(
        complaintRow({
          reply: 'پاسخ',
          repliedAt: new Date('2026-02-01T08:30:00.000Z'),
        }),
      );

      const result = await ctx.service.getPublicComplaint('abc123');

      expect(result.repliedAt).toBe('2026-02-01T08:30:00.000Z');
    });

    it('keeps a legacy reply visible when repliedAt is null', async () => {
      const ctx = setup();
      ctx.complaintRepository.findByLookupTokenHash.mockResolvedValue(
        complaintRow({ reply: 'پاسخ قدیمی', repliedAt: null }),
      );

      const result = await ctx.service.getPublicComplaint('abc123');

      // `reply` is the has-reply source of truth; no timestamp is invented.
      expect(result.reply).toBe('پاسخ قدیمی');
      expect(result.repliedAt).toBeNull();
    });

    it('reports an unknown, malformed or foreign token as the same 404', async () => {
      const ctx = setup();
      ctx.complaintRepository.findByLookupTokenHash.mockResolvedValue(null);

      const failure = ctx.service.getPublicComplaint('not-a-real-token');

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('complaint.complaint_not_found');
      await expect(failure).rejects.not.toBeInstanceOf(ForbiddenException);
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
        {
          status: 'in_review',
          reply: 'در حال بررسی است',
          repliedAt: anyValue(Date),
        },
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

      // The exact patch: an echoed status is left out, not written back, and
      // the reply carries its answer timestamp in the same write.
      expect(ctx.complaintRepository.updateOwned).toHaveBeenCalledWith(
        ownerId,
        row.id,
        { reply: 'پاسخ نهایی', repliedAt: anyValue(Date) },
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
        { reply: 'ثبت شد', repliedAt: anyValue(Date) },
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

  describe('notifyComplaint', () => {
    it('sends the stored reply to an email contact and reports success', async () => {
      const ctx = setup();
      const row = complaintRow({
        contact: 'customer@example.com',
        reply: 'سفارش شما اصلاح شد',
      });
      ctx.complaintRepository.findOwnedById.mockResolvedValue(row);
      ctx.messaging.send.mockResolvedValue({ success: true });

      const result = await ctx.service.notifyComplaint(ownerId, {
        complaintId: row.id,
      } as never);

      expect(ctx.complaintRepository.findOwnedById).toHaveBeenCalledWith(
        ownerId,
        row.id,
      );
      expect(ctx.messaging.send).toHaveBeenCalledWith({
        // The only generic title/body strategy; no new provider or strategy.
        kind: 'promotion',
        channel: 'email',
        address: { to: 'customer@example.com' },
        payload: {
          title: 'complaint.complaint_notification_title',
          body: 'سفارش شما اصلاح شد',
        },
        idempotencyKey: `complaint-reply:${row.id}`,
      });
      expect(result).toEqual({
        complaintId: row.id,
        channel: 'email',
        notified: true,
      });
      // The notify route is a send, never a write.
      expect(ctx.complaintRepository.updateOwned).not.toHaveBeenCalled();
      expect(ctx.complaintRepository.create).not.toHaveBeenCalled();
    });

    it('normalises a Persian-digit phone contact to sms digits', async () => {
      const ctx = setup();
      const row = complaintRow({ contact: '۰۹۱۲ ۳۴۵ ۶۷۸۹', reply: 'پاسخ' });
      ctx.complaintRepository.findOwnedById.mockResolvedValue(row);
      ctx.messaging.send.mockResolvedValue({ success: true });

      const result = await ctx.service.notifyComplaint(ownerId, {
        complaintId: row.id,
      } as never);

      expect(ctx.messaging.send).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: 'sms',
          address: { to: '09123456789' },
        }),
      );
      expect(result.channel).toBe('sms');
    });

    it('keeps an international prefix and strips typed separators', async () => {
      const ctx = setup();
      const row = complaintRow({
        contact: '+98 (912) 345-6789',
        reply: 'پاسخ',
      });
      ctx.complaintRepository.findOwnedById.mockResolvedValue(row);
      ctx.messaging.send.mockResolvedValue({ success: true });

      await ctx.service.notifyComplaint(ownerId, {
        complaintId: row.id,
      } as never);

      expect(ctx.messaging.send).toHaveBeenCalledWith(
        expect.objectContaining({
          channel: 'sms',
          address: { to: '+989123456789' },
        }),
      );
    });

    it('notifies a legacy reply whose repliedAt is null', async () => {
      const ctx = setup();
      const row = complaintRow({
        contact: '09123456789',
        reply: 'پاسخ قدیمی',
        repliedAt: null,
      });
      ctx.complaintRepository.findOwnedById.mockResolvedValue(row);
      ctx.messaging.send.mockResolvedValue({ success: true });

      const result = await ctx.service.notifyComplaint(ownerId, {
        complaintId: row.id,
      } as never);

      // `reply`, not repliedAt, decides "has an answer".
      expect(result.notified).toBe(true);
    });

    it('reports a rejected send as notified:false without throwing', async () => {
      const ctx = setup();
      const row = complaintRow({ contact: '09123456789', reply: 'پاسخ' });
      ctx.complaintRepository.findOwnedById.mockResolvedValue(row);
      ctx.messaging.send.mockResolvedValue({
        success: false,
        error: { code: 'provider_down', message: 'down' },
      });

      const result = await ctx.service.notifyComplaint(ownerId, {
        complaintId: row.id,
      } as never);

      // The reply is already saved: a delivery failure is a retry hint, not
      // an exception that would make the saved answer look lost.
      expect(result).toEqual({
        complaintId: row.id,
        channel: 'sms',
        notified: false,
      });
      expect(ctx.complaintRepository.updateOwned).not.toHaveBeenCalled();
    });

    it('reports a thrown strategy or adapter error as notified:false', async () => {
      const ctx = setup();
      const row = complaintRow({ contact: '09123456789', reply: 'پاسخ' });
      ctx.complaintRepository.findOwnedById.mockResolvedValue(row);
      ctx.messaging.send.mockRejectedValue(
        new Error("No message strategy registered for kind 'promotion'"),
      );

      const result = await ctx.service.notifyComplaint(ownerId, {
        complaintId: row.id,
      } as never);

      expect(result.notified).toBe(false);
      expect(ctx.complaintRepository.updateOwned).not.toHaveBeenCalled();
    });

    it('refuses to notify without a stored reply', async () => {
      const ctx = setup();
      const row = complaintRow({ contact: '09123456789', reply: '   ' });
      ctx.complaintRepository.findOwnedById.mockResolvedValue(row);

      const failure = ctx.service.notifyComplaint(ownerId, {
        complaintId: row.id,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow(
        'complaint.complaint_no_reply_to_notify',
      );
      expect(ctx.messaging.send).not.toHaveBeenCalled();
    });

    it('treats an empty contact as opt-out and sends nothing', async () => {
      const ctx = setup();
      const row = complaintRow({ contact: '', reply: 'پاسخ' });
      ctx.complaintRepository.findOwnedById.mockResolvedValue(row);

      const failure = ctx.service.notifyComplaint(ownerId, {
        complaintId: row.id,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow(
        'complaint.complaint_no_contact_channel',
      );
      expect(ctx.messaging.send).not.toHaveBeenCalled();
    });

    it('refuses a contact that is neither an email nor a phone', async () => {
      const ctx = setup();
      const row = complaintRow({
        contact: 'telegram: @customer',
        reply: 'پاسخ',
      });
      ctx.complaintRepository.findOwnedById.mockResolvedValue(row);

      const failure = ctx.service.notifyComplaint(ownerId, {
        complaintId: row.id,
      } as never);

      await expect(failure).rejects.toBeInstanceOf(BadRequestException);
      await expect(failure).rejects.toThrow(
        'complaint.complaint_no_contact_channel',
      );
      expect(ctx.messaging.send).not.toHaveBeenCalled();
    });

    it('reports a missing or foreign complaint as 404 before any send', async () => {
      const ctx = setup();
      ctx.complaintRepository.findOwnedById.mockResolvedValue(null);

      const failure = ctx.service.notifyComplaint(otherOwnerId, {
        complaintId: 'c-id',
      } as never);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('complaint.complaint_not_found');
      await expect(failure).rejects.not.toBeInstanceOf(ForbiddenException);
      expect(ctx.messaging.send).not.toHaveBeenCalled();
    });
  });
});
