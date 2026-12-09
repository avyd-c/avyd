import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ClockInDto, ClockOutDto } from './shift.dto';

const registerId = '4c1f0f7e-2b3a-4c5d-9e8f-0123456789ab';
const shiftId = '9f8e7d6c-5b4a-4392-8170-abcdef012345';

/**
 * Cash columns are Prisma `Int`. A decimal used to pass `@IsNumber()` and then
 * blow up inside Prisma as a 500; these pins keep it a 400 at the wire.
 */
describe('shift money DTOs', () => {
  it('accepts an integer opening cash', async () => {
    const dto = plainToInstance(ClockInDto, {
      cashRegisterId: registerId,
      openingCash: 500000,
    });
    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('rejects a fractional opening cash', async () => {
    const dto = plainToInstance(ClockInDto, {
      cashRegisterId: registerId,
      openingCash: 1000.5,
    });
    const errors = await validate(dto);
    expect(errors.map((error) => error.property)).toContain('openingCash');
  });

  it('accepts an integer closing cash and rejects a fractional one', async () => {
    const ok = plainToInstance(ClockOutDto, {
      shiftId,
      closingCash: 1250000,
    });
    await expect(validate(ok)).resolves.toHaveLength(0);

    const bad = plainToInstance(ClockOutDto, {
      shiftId,
      closingCash: 1250000.25,
    });
    const errors = await validate(bad);
    expect(errors.map((error) => error.property)).toContain('closingCash');
  });

  it('rejects a closing cash beyond the Int column ceiling', async () => {
    const dto = plainToInstance(ClockOutDto, {
      shiftId,
      closingCash: 2_147_483_648,
    });
    const errors = await validate(dto);
    expect(errors.map((error) => error.property)).toContain('closingCash');
  });
});
