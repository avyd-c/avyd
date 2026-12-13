import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  AdminUpdateUserDto,
  trimStringToAbsent,
} from './admin-update-user.dto';

describe('AdminUpdateUserDto reason', () => {
  it('trims a reason and keeps its text', () => {
    const instance = plainToInstance(AdminUpdateUserDto, {
      reason: '  abusive orders  ',
    });

    expect(instance.reason).toBe('abusive orders');
  });

  it('treats an all-blank reason as absent, like the other blank controls', () => {
    const instance = plainToInstance(AdminUpdateUserDto, { reason: '   ' });

    // The service's `!dto.reason` check sees the same value a missing key
    // would produce, so a whitespace-only body cannot satisfy the guard.
    expect(instance.reason).toBeUndefined();
  });

  it('leaves non-string values untouched for the validators', () => {
    expect(trimStringToAbsent({ value: 42 })).toBe(42);
    expect(trimStringToAbsent({ value: null })).toBeNull();
  });

  it('accepts a whitespace-only reason as absent', async () => {
    const instance = plainToInstance(AdminUpdateUserDto, { reason: '   ' });

    expect(await validate(instance)).toHaveLength(0);
  });

  it('rejects a reason over 500 characters with the i18n key', async () => {
    const instance = plainToInstance(AdminUpdateUserDto, {
      reason: 'x'.repeat(501),
    });

    const errors = await validate(instance);

    const reasonError = errors.find((error) => error.property === 'reason');
    expect(reasonError?.constraints).toMatchObject({
      maxLength: 'admin.deactivation_reason_too_long',
    });
  });
});
