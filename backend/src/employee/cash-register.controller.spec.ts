import { randomUUID } from 'crypto';
import { CashRegisterController } from './cash-register.controller';
import { ResponseFactory } from 'src/common/response/response.factory';
import { MessageResult } from 'src/common/response/result';

const ownerId = randomUUID();
const callerId = randomUUID();

function setup() {
  const service = {
    list: jest.fn().mockResolvedValue({ items: [] }),
    listForEmployee: jest.fn().mockResolvedValue({ items: [] }),
  };
  const results = new ResponseFactory();
  const controller = new CashRegisterController(service as never, results);
  return { controller, service };
}

describe('CashRegisterController', () => {
  it('lists every owner register for a user caller', async () => {
    const { controller, service } = setup();

    const result = await controller.list({
      userId: ownerId,
      role: 'user',
    } as never);

    expect(service.list).toHaveBeenCalledWith(ownerId);
    expect(service.listForEmployee).not.toHaveBeenCalled();
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('cash_register.list_fetched');
  });

  it('lists only the assigned registers for an employee caller', async () => {
    const { controller, service } = setup();

    const result = await controller.list({
      userId: callerId,
      ownerId,
      role: 'employee',
    } as never);

    expect(service.listForEmployee).toHaveBeenCalledWith(ownerId, callerId);
    expect(service.list).not.toHaveBeenCalled();
    expect(result).toBeInstanceOf(MessageResult);
    expect(result.messageKey).toBe('cash_register.list_fetched');
  });

  it('returns an empty list (never 404) when the employee has no links', async () => {
    const { controller, service } = setup();
    service.listForEmployee.mockResolvedValue({ items: [] });

    const result = await controller.list({
      userId: callerId,
      ownerId,
      role: 'employee',
    } as never);

    expect(service.listForEmployee).toHaveBeenCalledWith(ownerId, callerId);
    expect((result as MessageResult<{ items: unknown[] }>).data).toEqual({
      items: [],
    });
  });
});
