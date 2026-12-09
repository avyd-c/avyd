import 'reflect-metadata';
import { randomUUID } from 'crypto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { GetRecommendationsDto } from './get-recommendations.dto';

async function validateQuery(plain: Record<string, unknown>) {
  const instance = plainToInstance(GetRecommendationsDto, plain);
  const errors = await validate(instance, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { instance, errors };
}

describe('GetRecommendationsDto', () => {
  it('accepts an empty query (no rule input is still a 200)', async () => {
    const { instance, errors } = await validateQuery({});

    expect(errors).toHaveLength(0);
    expect(instance.history).toBeUndefined();
  });

  it('normalises a single history id into a one-element array', async () => {
    const id = randomUUID();
    const { instance, errors } = await validateQuery({ history: id });

    expect(errors).toHaveLength(0);
    expect(instance.history).toEqual([id]);
  });

  it('splits a comma-joined history value into ids', async () => {
    const first = randomUUID();
    const second = randomUUID();
    const { instance, errors } = await validateQuery({
      history: `${first},${second}`,
    });

    expect(errors).toHaveLength(0);
    expect(instance.history).toEqual([first, second]);
  });

  it('drops empty history fragments', async () => {
    const id = randomUUID();
    const { instance, errors } = await validateQuery({
      history: `${id}, ,`,
    });

    expect(errors).toHaveLength(0);
    expect(instance.history).toEqual([id]);
  });

  it('rejects an unknown query key (ValidationPipe is exact)', async () => {
    const { errors } = await validateQuery({ snack: 'chips' });

    expect(errors.length).toBeGreaterThan(0);
  });

  it('rejects an hour outside 0-23', async () => {
    const { errors } = await validateQuery({ hour: '25' });

    expect(errors.length).toBeGreaterThan(0);
  });
});
