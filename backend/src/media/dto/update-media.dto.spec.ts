import 'reflect-metadata';
import { randomUUID } from 'crypto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateMediaDto } from './update-media.dto';

async function validateDto(body: Record<string, unknown>) {
  const instance = plainToInstance(UpdateMediaDto, body);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

describe('UpdateMediaDto', () => {
  it('accepts a folder and tag patch', async () => {
    expect(
      await validateDto({
        id: randomUUID(),
        folder: 'hero',
        tags: ['summer'],
      }),
    ).toHaveLength(0);
  });

  it('rejects a malformed id', async () => {
    const errors = await validateDto({ id: 'nope', folder: 'hero' });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('id');
  });

  it('rejects a folder that could become a path', async () => {
    const errors = await validateDto({ id: randomUUID(), folder: '../x' });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('folder');
  });

  it('rejects more than ten tags', async () => {
    const errors = await validateDto({
      id: randomUUID(),
      tags: Array.from({ length: 11 }, (_, i) => `t${i}`),
    });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('tags');
  });
});
