import 'reflect-metadata';
import { IsNotEmpty, IsString } from 'class-validator';
import { AppValidationException } from '../response/app-validation.exception';
import { AppValidationPipe } from './app-validation.pipe';

class CreateThingDto {
  @IsNotEmpty()
  @IsString()
  name: string;
}

function setup() {
  // Identity translation: assertions stay on keys, never on sentences.
  const translate = jest.fn((key: string) => key);
  const pipe = new AppValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    translate,
  });
  return { pipe, translate };
}

function bodyOf() {
  return {
    type: 'body' as const,
    metatype: CreateThingDto,
  };
}

describe('AppValidationPipe', () => {
  it('passes a valid body through untouched', async () => {
    const { pipe } = setup();

    await expect(pipe.transform({ name: 'Sara' }, bodyOf())).resolves.toEqual({
      name: 'Sara',
    });
  });

  it('turns a null body into a 400, never a 500 TypeError', async () => {
    const { pipe } = setup();

    const failure = pipe.transform(null, bodyOf());

    // class-validator's `validate()` throws a bare TypeError on null, which
    // the global filter would answer with a 500. The pipe coerces first.
    await expect(failure).rejects.toBeInstanceOf(AppValidationException);
    await expect(failure).rejects.not.toThrow(TypeError);
  });

  it('turns a missing body into a 400 as well', async () => {
    const { pipe } = setup();

    await expect(pipe.transform(undefined, bodyOf())).rejects.toBeInstanceOf(
      AppValidationException,
    );
  });

  it('leaves an absent primitive query param undefined, not "[object Object]"', async () => {
    const { pipe } = setup();

    await expect(
      pipe.transform(undefined, {
        type: 'query',
        metatype: String,
        data: 'lang',
      }),
    ).resolves.toBeUndefined();
  });

  it('reports an unknown field with the whitelist key', async () => {
    const { pipe } = setup();

    const failure = pipe.transform({ name: 'Sara', bogus: 1 }, bodyOf());

    await expect(failure).rejects.toBeInstanceOf(AppValidationException);
    const err = await failure.catch((e: unknown) => e);
    const errors = (err as AppValidationException).fieldErrors;
    expect(errors).toHaveLength(1);
    expect(errors[0].field).toBe('bogus');
    expect(errors[0].code).toBe('validation.whitelistValidation');
  });

  it('resolves one entry per field, not per constraint', async () => {
    const { pipe } = setup();

    const failure = pipe.transform({ name: '' }, bodyOf());

    const err = await failure.catch((e: unknown) => e);
    const errors = (err as AppValidationException).fieldErrors;
    expect(errors).toHaveLength(1);
    expect(errors[0].field).toBe('name');
  });
});
