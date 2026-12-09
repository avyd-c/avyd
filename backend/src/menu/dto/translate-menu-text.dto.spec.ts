import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate, ValidationError } from 'class-validator';
import { TranslateMenuTextDto } from './translate-menu-text.dto';

async function validateBody(body: Record<string, unknown>) {
  const instance = plainToInstance(TranslateMenuTextDto, body);
  return validate(instance, { whitelist: true, forbidNonWhitelisted: true });
}

/** What the caller is told, as the validation messages of one property. */
function messagesOf(error: ValidationError | undefined): string[] {
  return Object.values(error?.constraints ?? {});
}

describe('TranslateMenuTextDto', () => {
  it('accepts a piece of menu text and a language pair', async () => {
    expect(
      await validateBody({ text: 'برگر چیزبرگر', from: 'fa', to: 'en' }),
    ).toHaveLength(0);
  });

  it('trims the text and lowercases the language codes', async () => {
    const instance = plainToInstance(TranslateMenuTextDto, {
      text: '  نوشابه  ',
      from: ' FA ',
      to: ' EN ',
    });

    expect(await validate(instance)).toHaveLength(0);
    expect(instance.text).toBe('نوشابه');
    expect(instance.from).toBe('fa');
    expect(instance.to).toBe('en');
  });

  it('rejects empty text with the bare translate_text_empty key', async () => {
    const errors = await validateBody({ text: '', from: 'fa', to: 'en' });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('text');
    // A key, never a sentence: the exception filter translates it.
    expect(messagesOf(errors[0])).toEqual(['menu.translate_text_empty']);
  });

  it('rejects text that is only whitespace once trimmed', async () => {
    const errors = await validateBody({ text: '    ', from: 'fa', to: 'en' });

    expect(errors).toHaveLength(1);
    expect(messagesOf(errors[0])).toEqual(['menu.translate_text_empty']);
  });

  it('rejects text above the length cap', async () => {
    const errors = await validateBody({
      text: 'x'.repeat(501),
      from: 'fa',
      to: 'en',
    });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('text');
  });

  it('rejects a language the menus do not carry', async () => {
    const errors = await validateBody({ text: 'برگر', from: 'de', to: 'en' });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('from');
  });

  it('rejects a target language the menus do not carry', async () => {
    const errors = await validateBody({ text: 'برگر', from: 'fa', to: 'fr' });

    expect(errors).toHaveLength(1);
    expect(errors[0].property).toBe('to');
  });

  it('rejects an undeclared field with the whitelist constraint', async () => {
    const errors = await validateBody({
      text: 'برگر',
      from: 'fa',
      to: 'en',
      bogus: 1,
    });

    expect(errors).toHaveLength(1);
    expect(Object.keys(errors[0].constraints ?? {})).toContain(
      'whitelistValidation',
    );
  });
});
