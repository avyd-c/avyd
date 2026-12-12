import { randomUUID } from 'crypto';
import {
  DataResult,
  MessageResult,
  PaginatedResult,
} from '../../common/response/result';
import { ResponseFactory } from '../../common/response/response.factory';
import { ListCustomersDto } from '../dto/list-customers.dto';
import { CustomerController } from './customer.controller';

const ownerId = randomUUID();
const customerId = randomUUID();

function customerView(overrides: Record<string, unknown> = {}) {
  return {
    id: customerId,
    _id: customerId,
    name: 'علی',
    phone: '09123456789',
    notes: '',
    preferences: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

function setup() {
  const customerService = {
    create: jest.fn(),
    list: jest.fn(),
    getById: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    requireOwned: jest.fn(),
    resolveOrCreateByPhone: jest.fn(),
    linkDebtsByPhone: jest.fn(),
  };
  const results = new ResponseFactory();
  const controller = new CustomerController(customerService as never, results);
  return { controller, customerService };
}

describe('CustomerController', () => {
  it('lists as a paginated result with the DTO bounds', async () => {
    const { controller, customerService } = setup();
    customerService.list.mockResolvedValue({
      items: [customerView()],
      total: 1,
    });
    const query = Object.assign(new ListCustomersDto(), { page: 2, limit: 5 });

    const result = await controller.listCustomers(query, {
      userId: ownerId,
    } as never);

    expect(customerService.list).toHaveBeenCalledWith(ownerId, query);
    expect(result).toBeInstanceOf(PaginatedResult);
    expect(result).toMatchObject({ page: 2, limit: 5, total: 1 });
  });

  it('reads one customer as plain data', async () => {
    const { controller, customerService } = setup();
    customerService.getById.mockResolvedValue(customerView());

    const result = await controller.getCustomerById(
      { id: customerId } as never,
      { userId: ownerId } as never,
    );

    expect(customerService.getById).toHaveBeenCalledWith(ownerId, customerId);
    expect(result).toBeInstanceOf(DataResult);
    expect(result).toMatchObject({ data: { id: customerId } });
  });

  it('creates with the created message key', async () => {
    const { controller, customerService } = setup();
    customerService.create.mockResolvedValue(customerView());
    const dto = { name: 'علی', phone: '09123456789' } as never;

    const result = await controller.createCustomer(dto, {
      userId: ownerId,
    } as never);

    expect(customerService.create).toHaveBeenCalledWith(ownerId, dto);
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('customer.customer_created');
  });

  it('updates with the updated message key', async () => {
    const { controller, customerService } = setup();
    customerService.update.mockResolvedValue(customerView());
    const dto = { id: customerId, name: 'رضا' } as never;

    const result = await controller.updateCustomer(dto, {
      userId: ownerId,
    } as never);

    expect(customerService.update).toHaveBeenCalledWith(ownerId, dto);
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('customer.customer_updated');
  });

  it('deletes softly and answers with the deleted message only', async () => {
    const { controller, customerService } = setup();
    customerService.remove.mockResolvedValue(undefined);

    const result = await controller.deleteCustomer(
      { id: customerId } as never,
      { userId: ownerId } as never,
    );

    expect(customerService.remove).toHaveBeenCalledWith(ownerId, customerId);
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('customer.customer_deleted');
  });
});
