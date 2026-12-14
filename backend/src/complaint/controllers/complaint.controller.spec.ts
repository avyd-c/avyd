/*
 * Route handlers are read as values below so their decorator metadata can be
 * inspected. They are never invoked unbound.
 */
/* eslint-disable @typescript-eslint/unbound-method */
import { NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ThrottlerGuard } from '@nestjs/throttler';
import { randomUUID } from 'crypto';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { ComplaintController } from './complaint.controller';
import { ResponseFactory } from 'src/common/response/response.factory';
import {
  DataResult,
  MessageResult,
  PaginatedResult,
} from 'src/common/response/result';

const ownerId = randomUUID();
const complaintId = randomUUID();

function complaintView(overrides: Record<string, unknown> = {}) {
  return {
    id: complaintId,
    type: 'food_quality',
    status: 'new',
    text: 'غذای من سرد بود',
    contact: '',
    reply: '',
    orderId: null,
    slug: 'lunch-menu',
    ...overrides,
  };
}

function setup() {
  const complaintService = {
    createPublicComplaint: jest.fn(),
    getPublicComplaint: jest.fn(),
    listComplaints: jest.fn(),
    getComplaintDetail: jest.fn(),
    updateComplaint: jest.fn(),
    notifyComplaint: jest.fn(),
  };
  const results = new ResponseFactory();
  const controller = new ComplaintController(
    complaintService as never,
    results,
  );
  return { controller, complaintService };
}

describe('ComplaintController', () => {
  it('creates a public complaint with a message key', async () => {
    const { controller, complaintService } = setup();
    complaintService.createPublicComplaint.mockResolvedValue(complaintView());
    const dto = {
      slug: 'lunch-menu',
      type: 'food_quality',
      text: 'غذای من سرد بود',
    } as never;

    const result = await controller.createPublicComplaint(dto);

    expect(complaintService.createPublicComplaint).toHaveBeenCalledWith(dto);
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('complaint.complaint_created');
  });

  it('reads a public complaint by token as plain data', async () => {
    const { controller, complaintService } = setup();
    const publicView = {
      status: 'in_review',
      reply: 'پاسخ',
      repliedAt: '2026-02-01T08:30:00.000Z',
      createdAt: '2026-01-10T10:00:00.000Z',
    };
    complaintService.getPublicComplaint.mockResolvedValue(publicView);
    const token = 'a'.repeat(64);

    const result = await controller.getPublicComplaint({ token } as never);

    expect(complaintService.getPublicComplaint).toHaveBeenCalledWith(token);
    expect(result).toBeInstanceOf(DataResult);
    expect(result.data).toEqual(publicView);
  });

  it('notifies the customer with the sent message key', async () => {
    const { controller, complaintService } = setup();
    const notifyView = { complaintId, channel: 'sms', notified: true };
    complaintService.notifyComplaint.mockResolvedValue(notifyView);
    const dto = { complaintId } as never;

    const result = await controller.notifyComplaint(dto, {
      userId: ownerId,
    } as never);

    expect(complaintService.notifyComplaint).toHaveBeenCalledWith(ownerId, dto);
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('complaint.complaint_notification_sent');
    expect(result.data).toEqual(notifyView);
  });

  it('answers a failed delivery with the failure key, not an exception', async () => {
    const { controller, complaintService } = setup();
    complaintService.notifyComplaint.mockResolvedValue({
      complaintId,
      channel: 'email',
      notified: false,
    });

    const result = await controller.notifyComplaint(
      { complaintId } as never,
      { userId: ownerId } as never,
    );

    // The reply is already saved: a failed send is a warning, never a 500.
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('complaint.complaint_notification_failed');
    expect(result.data).toMatchObject({ notified: false });
  });

  it('answers the notify action with 200, never the POST default 201', () => {
    // The contract pins the soft-failure response at 200; Nest would answer
    // 201 for a POST without this metadata.
    const httpCode: unknown = Reflect.getMetadata(
      '__httpCode__',
      ComplaintController.prototype.notifyComplaint,
    );
    expect(httpCode).toBe(200);
  });

  it('derives the owner from an employee caller for notify', async () => {
    const { controller, complaintService } = setup();
    complaintService.notifyComplaint.mockResolvedValue({
      complaintId,
      channel: 'sms',
      notified: true,
    });
    const employeeId = randomUUID();
    const dto = { complaintId } as never;

    await controller.notifyComplaint(dto, {
      userId: employeeId,
      ownerId,
      role: 'employee',
    } as never);

    expect(complaintService.notifyComplaint).toHaveBeenCalledWith(ownerId, dto);
  });

  it('lists the owner complaints as a page with pagination meta', async () => {
    const { controller, complaintService } = setup();
    complaintService.listComplaints.mockResolvedValue({
      items: [complaintView()],
      total: 1,
    });
    const query = { pageNumber: 1, pageSize: 20 } as never;

    const result = await controller.listComplaints(query, {
      userId: ownerId,
    } as never);

    expect(complaintService.listComplaints).toHaveBeenCalledWith(
      ownerId,
      query,
    );
    expect(result).toBeInstanceOf(PaginatedResult);
    expect(result).toMatchObject({ page: 1, limit: 20, total: 1 });
  });

  it('derives the owner from an employee caller for the list', async () => {
    const { controller, complaintService } = setup();
    complaintService.listComplaints.mockResolvedValue({ items: [], total: 0 });
    const employeeId = randomUUID();
    const query = { pageNumber: 1, pageSize: 20 } as never;

    await controller.listComplaints(query, {
      userId: employeeId,
      ownerId,
      role: 'employee',
    } as never);

    expect(complaintService.listComplaints).toHaveBeenCalledWith(
      ownerId,
      query,
    );
  });

  it('reads one owned complaint as plain data', async () => {
    const { controller, complaintService } = setup();
    complaintService.getComplaintDetail.mockResolvedValue(complaintView());

    const result = await controller.getComplaintById(
      { id: complaintId } as never,
      { userId: ownerId } as never,
    );

    expect(complaintService.getComplaintDetail).toHaveBeenCalledWith(
      ownerId,
      complaintId,
    );
    expect(result).toBeInstanceOf(DataResult);
    expect(result).not.toBeInstanceOf(MessageResult);
  });

  it('updates a complaint with a message key and forwards ownerId first', async () => {
    const { controller, complaintService } = setup();
    complaintService.updateComplaint.mockResolvedValue(
      complaintView({ status: 'in_review' }),
    );
    const dto = { complaintId, status: 'in_review' } as never;

    const result = await controller.updateComplaint(dto, {
      userId: ownerId,
    } as never);

    expect(complaintService.updateComplaint).toHaveBeenCalledWith(ownerId, dto);
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('complaint.complaint_updated');
  });

  it('propagates an unknown complaint as 404 with the raw key', async () => {
    const { controller, complaintService } = setup();
    complaintService.getComplaintDetail.mockRejectedValue(
      new NotFoundException('complaint.complaint_not_found'),
    );

    const failure = controller.getComplaintById(
      { id: complaintId } as never,
      { userId: ownerId } as never,
    );

    await expect(failure).rejects.toBeInstanceOf(NotFoundException);
    await expect(failure).rejects.toThrow('complaint.complaint_not_found');
  });

  it('propagates a foreign complaint update as 404 with the raw key', async () => {
    const { controller, complaintService } = setup();
    complaintService.updateComplaint.mockRejectedValue(
      new NotFoundException('complaint.complaint_not_found'),
    );

    const failure = controller.updateComplaint(
      { complaintId, status: 'in_review' } as never,
      { userId: ownerId } as never,
    );

    await expect(failure).rejects.toBeInstanceOf(NotFoundException);
    await expect(failure).rejects.toThrow('complaint.complaint_not_found');
  });
});

describe('ComplaintController route metadata (#295)', () => {
  const LIMIT_METADATA = 'THROTTLER:LIMITdefault';
  const TTL_METADATA = 'THROTTLER:TTLdefault';

  function guardsOf(handler: (...args: never[]) => unknown) {
    return (Reflect.getMetadata(GUARDS_METADATA, handler) ?? []) as unknown[];
  }

  it('keeps both public routes unauthenticated but throttled at 60/min', () => {
    const handlers = [
      ComplaintController.prototype.createPublicComplaint,
      ComplaintController.prototype.getPublicComplaint,
    ];

    for (const handler of handlers) {
      // ThrottlerGuard is what applies the limit; @Throttle alone is inert
      // under the global ThrottlerSkipGuard.
      expect(guardsOf(handler)).toEqual([ThrottlerGuard]);
      expect(Reflect.getMetadata(LIMIT_METADATA, handler)).toBe(60);
      expect(Reflect.getMetadata(TTL_METADATA, handler)).toBe(60000);
    }
  });

  it('guards the notify action for user and admin with a 10/min bucket', () => {
    const handler = ComplaintController.prototype.notifyComplaint;

    expect(guardsOf(handler)).toEqual([
      JwtAuthGuard,
      RolesGuard,
      ThrottlerGuard,
    ]);
    expect(Reflect.getMetadata('roles', handler)).toEqual(['user', 'admin']);
    expect(Reflect.getMetadata(LIMIT_METADATA, handler)).toBe(10);
    expect(Reflect.getMetadata(TTL_METADATA, handler)).toBe(60000);
  });

  it('declares the public read before the id route', () => {
    const methods = Object.getOwnPropertyNames(ComplaintController.prototype);
    // Fastify/Nest must never read `public` as an `:id`.
    expect(methods.indexOf('getPublicComplaint')).toBeLessThan(
      methods.indexOf('getComplaintById'),
    );
  });
});
