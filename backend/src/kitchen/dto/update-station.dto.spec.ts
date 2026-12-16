import 'reflect-metadata';
import { randomUUID } from 'crypto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateStationDto } from './update-station.dto';

function updateDto(overrides: Record<string, unknown> = {}) {
  return plainToInstance(UpdateStationDto, {
    id: randomUUID(),
    ...overrides,
  });
}

async function validateDto(dto: object) {
  return validate(dto, { whitelist: true, forbidNonWhitelisted: true });
}

describe('UpdateStationDto name (#203)', () => {
  it('accepts an update without a name', async () => {
    expect(await validateDto(updateDto())).toHaveLength(0);
  });

  it('trims a name before storing it', async () => {
    const dto = updateDto({ name: '  Grill  ' });

    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.name).toBe('Grill');
  });

  it('rejects a blank name after trimming', async () => {
    // MinLength runs on the transformed value: '   ' is '' by then.
    const errors = await validateDto(updateDto({ name: '   ' }));

    expect(errors.some((e) => e.property === 'name')).toBe(true);
  });

  it('rejects a name longer than 60 characters', async () => {
    const errors = await validateDto(updateDto({ name: 'x'.repeat(61) }));

    expect(errors.some((e) => e.property === 'name')).toBe(true);
  });
});
