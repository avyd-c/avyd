import { randomUUID } from 'crypto';
import { ForbiddenException } from '@nestjs/common';
import { ShiftController } from './shift.controller';
import { ResponseFactory } from 'src/common/response/response.factory';
import { MessageResult } from 'src/common/response/result';

const ownerId = randomUUID();
const employeeId = randomUUID();
const registerId = randomUUID();

function setup() {
  const service = {
    clockIn: jest.fn().mockResolvedValue({ shift: {} }),
    clockOut: jest.fn().mockResolvedValue({ shift: {} }),
    getOpenShift: jest.fn().mockResolvedValue({ shift: null }),
    getOpenOwnerShift: jest.fn().mockResolvedValue({ shift: null }),
    list: jest.fn().mockResolvedValue({ items: [] }),
    report: jest.fn().mockResolvedValue({ items: [], totals: {} }),
    performance: jest.fn().mockResolvedValue({ items: [] }),
    getShift: jest.fn().mockResolvedValue({ shift: {} }),
  };
  const results = new ResponseFactory();
  const controller = new ShiftController(service as never, results);
  return { controller, service };
}

describe('ShiftController', () => {
  describe('clockIn', () => {
    it('ignores the body employee for an employee caller and uses the token identity', async () => {
      const { controller, service } = setup();

      const result = await controller.clockIn(
        {
          cashRegisterId: registerId,
          employeeId: randomUUID(),
          openingCash: 100,
        } as never,
        { userId: employeeId, ownerId, role: 'employee' } as never,
      );

      expect(service.clockIn).toHaveBeenCalledWith(
        ownerId,
        employeeId,
        registerId,
        100,
      );
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('shift.clocked_in');
    });

    it('self-opens with a null employee when the owner sends none', async () => {
      const { controller, service } = setup();

      await controller.clockIn(
        { cashRegisterId: registerId } as never,
        { userId: ownerId, role: 'user' } as never,
      );

      expect(service.clockIn).toHaveBeenCalledWith(
        ownerId,
        null,
        registerId,
        undefined,
      );
    });

    it('forwards an explicit employee uuid for an owner open', async () => {
      const { controller, service } = setup();

      await controller.clockIn(
        { cashRegisterId: registerId, employeeId } as never,
        { userId: ownerId, role: 'user' } as never,
      );

      expect(service.clockIn).toHaveBeenCalledWith(
        ownerId,
        employeeId,
        registerId,
        undefined,
      );
    });

    it('still lets the service reject an unassigned register for a capable employee', async () => {
      const { controller, service } = setup();
      service.clockIn.mockRejectedValue(
        new ForbiddenException('shift.register_not_assigned'),
      );

      const call = controller.clockIn(
        { cashRegisterId: registerId } as never,
        {
          userId: employeeId,
          ownerId,
          role: 'employee',
          capabilities: ['shifts:write'],
        } as never,
      );

      // A capability never bypasses register assignment: the service owns it.
      await expect(call).rejects.toMatchObject({
        message: 'shift.register_not_assigned',
      });
      expect(service.clockIn).toHaveBeenCalledTimes(1);
    });
  });

  describe('open', () => {
    it('reads the employee open shift for an employee caller', async () => {
      const { controller, service } = setup();

      const result = await controller.open({
        userId: employeeId,
        ownerId,
        role: 'employee',
      } as never);

      expect(service.getOpenShift).toHaveBeenCalledWith(employeeId);
      expect(service.getOpenOwnerShift).not.toHaveBeenCalled();
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('shift.open_fetched');
    });

    it('reads the owner-self open shift for an owner caller', async () => {
      const { controller, service } = setup();

      const result = await controller.open({
        userId: ownerId,
        role: 'user',
      } as never);

      expect(service.getOpenOwnerShift).toHaveBeenCalledWith(ownerId);
      expect(service.getOpenShift).not.toHaveBeenCalled();
      expect(result).toBeInstanceOf(MessageResult);
      expect(result.messageKey).toBe('shift.open_fetched');
    });
  });

  describe('reads', () => {
    it('forces the shift list to the caller for employees', async () => {
      const { controller, service } = setup();
      const query = { from: '2026-10-01' } as never;

      await controller.list(query, {
        userId: employeeId,
        ownerId,
        role: 'employee',
      } as never);

      expect(service.list).toHaveBeenCalledWith(ownerId, query, employeeId);
    });

    it('lists without a forced employee for owners', async () => {
      const { controller, service } = setup();
      const query = { employeeId } as never;

      await controller.list(query, {
        userId: ownerId,
        role: 'user',
      } as never);

      expect(service.list).toHaveBeenCalledWith(ownerId, query, undefined);
    });

    it('forces the report to the caller for employees', async () => {
      const { controller, service } = setup();
      const query = {} as never;

      await controller.report(query, {
        userId: employeeId,
        ownerId,
        role: 'employee',
      } as never);

      expect(service.report).toHaveBeenCalledWith(ownerId, query, employeeId);
    });

    it('forces performance to the caller for employees', async () => {
      const { controller, service } = setup();
      const query = {} as never;

      const result = await controller.performance(query, {
        userId: employeeId,
        ownerId,
        role: 'employee',
      } as never);

      expect(service.performance).toHaveBeenCalledWith(
        ownerId,
        query,
        employeeId,
      );
      expect(result.messageKey).toBe('shift.performance_fetched');
    });
  });
});
