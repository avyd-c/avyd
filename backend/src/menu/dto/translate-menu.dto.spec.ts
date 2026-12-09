import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { randomUUID } from 'crypto';
import { TranslateMenuDto } from './translate-menu.dto';

async function validateBody(body: Record<string, unknown>) {
  const instance = plainToInstance(TranslateMenuDto, body);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

/** One property's reported constraint names, for shape assertions. */
function constraintsOf(error: ValidationError | undefined): string[] {
  return Object.keys(error?.constraints ?? {});
}

describe('TranslateMenuDto', () => {
  it('accepts a menu id and a target language', async () => {
    expect(await validateBody({ id: randomUUID(), to: 'en' })).toHaveLength(0);
  });

  it('trims and lowercases the language code', async () => {
    const instance = plainToInstance(TranslateMenuDto, {
      id: randomUUID(),
      to: ' EN ',
    });

    expect(await validate(instance)).toHaveLength(0);
    expect(instance.to).toBe('en');
  });

  it('rejects an id that is not a UUID with the isUuid constraint', async () => {
    const errors = await validateBody({ id: 'not-an-id', to: 'en' });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('id');
    expect(constraintsOf(errors[0])).toContain('isUuid');
  });

  it('rejects a language the menus do not carry', async () => {
    const errors = await validateBody({
      id: randomUUID(),
      to: 'de',
    });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('to');
  });

  it('rejects an empty language code', async () => {
    const errors = await validateBody({
      id: randomUUID(),
      to: '',
    });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('to');
  });

  it('rejects an undeclared field with the whitelist constraint', async () => {
    const errors = await validateBody({
      id: randomUUID(),
      to: 'en',
      bogus: 1,
    });

    expect(errors).toHaveLength(1);
    expect(constraintsOf(errors[0])).toContain('whitelistValidation');
  });
});
