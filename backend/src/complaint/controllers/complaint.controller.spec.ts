import { NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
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
    listComplaints: jest.fn(),
    getComplaintDetail: jest.fn(),
    updateComplaint: jest.fn(),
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
