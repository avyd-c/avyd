import 'reflect-metadata';
import { randomUUID } from 'crypto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DeleteManyMediaDto } from './delete-many-media.dto';

/**
 * The batch-delete body is the only accepted shape (`{ ids }`), and the global
 * pipe is `whitelist + forbidNonWhitelisted`, so these assertions pin the 400
 * path the service never sees: validation rejects before any ownership read.
 */
async function validateDto(body: Record<string, unknown>) {
  const instance = plainToInstance(DeleteManyMediaDto, body);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

describe('DeleteManyMediaDto', () => {
  it('accepts 1..50 UUIDs', async () => {
    expect(await validateDto({ ids: [randomUUID()] })).toHaveLength(0);
    expect(
      await validateDto({
        ids: Array.from({ length: 50 }, () => randomUUID()),
      }),
    ).toHaveLength(0);
  });

  it('rejects an empty batch', async () => {
    const errors = await validateDto({ ids: [] });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('ids');
    expect(Object.keys(errors[0].constraints ?? {})).toContain('arrayMinSize');
  });

  it('rejects more than fifty ids instead of truncating', async () => {
    const errors = await validateDto({
      ids: Array.from({ length: 51 }, () => randomUUID()),
    });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('ids');
    expect(Object.keys(errors[0].constraints ?? {})).toContain('arrayMaxSize');
  });

  it('rejects a non-UUID element', async () => {
    const errors = await validateDto({ ids: [randomUUID(), 'not-a-uuid'] });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('ids');
    expect(Object.keys(errors[0].constraints ?? {})).toContain('isUuid');
  });

  it('rejects an undeclared body field with the whitelist constraint', async () => {
    const errors = await validateDto({ ids: [randomUUID()], owner: 'x' });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('owner');
    expect(Object.keys(errors[0].constraints ?? {})).toContain(
      'whitelistValidation',
    );
  });
});
