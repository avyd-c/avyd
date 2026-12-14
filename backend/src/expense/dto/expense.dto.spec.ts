import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { randomUUID } from 'crypto';
import { CreateExpenseDto } from './create-expense.dto';
import { UpdateExpenseDto } from './update-expense.dto';
import { ListExpensesDto } from './list-expenses.dto';
import {
  EXPENSE_AMOUNT_MAX,
  EXPENSE_NOTE_MAX_LENGTH,
} from '../expense-categories';

const mediaId = randomUUID();

function createDto(overrides: Record<string, unknown> = {}) {
  return plainToInstance(CreateExpenseDto, {
    category: 'rent',
    amount: 500_000,
    date: '2026-12-14',
    ...overrides,
  });
}

function updateDto(overrides: Record<string, unknown> = {}) {
  return plainToInstance(UpdateExpenseDto, {
    id: randomUUID(),
    ...overrides,
  });
}

function listDto(overrides: Record<string, unknown> = {}) {
  return plainToInstance(ListExpensesDto, overrides);
}

function validateDto(dto: object) {
  return validate(dto, { whitelist: true, forbidNonWhitelisted: true });
}

/** The failing property names, for a compact assertion. */
function failed(errors: { property: string }[]): string[] {
  return errors.map((error) => error.property);
}

describe('CreateExpenseDto (#271)', () => {
  it('accepts the minimal body', async () => {
    expect(await validateDto(createDto())).toHaveLength(0);
  });

  it('coerces a numeric string amount to a number', async () => {
    const dto = createDto({ amount: '500000' });

    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.amount).toBe(500_000);
  });

  it('rejects a zero, negative, fractional or over-cap amount', async () => {
    for (const amount of [0, -1, 10.5, EXPENSE_AMOUNT_MAX + 1]) {
      const errors = await validateDto(createDto({ amount }));

      expect(failed(errors)).toContain('amount');
    }
  });

  it('accepts the exact amount cap', async () => {
    const dto = createDto({ amount: EXPENSE_AMOUNT_MAX });

    expect(await validateDto(dto)).toHaveLength(0);
  });

  it('rejects an unknown category instead of persisting it', async () => {
    const errors = await validateDto(createDto({ category: 'bribes' }));

    expect(failed(errors)).toContain('category');
  });

  it('rejects a malformed date', async () => {
    const errors = await validateDto(createDto({ date: 'not-a-date' }));

    expect(failed(errors)).toContain('date');
  });

  it('accepts a full ISO instant as the date', async () => {
    const dto = createDto({ date: '2026-12-14T10:30:00.000Z' });

    expect(await validateDto(dto)).toHaveLength(0);
  });

  it('trims the note and rejects one over the cap', async () => {
    const dto = createDto({ note: '  اجاره مغازه  ' });
    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.note).toBe('اجاره مغازه');

    const longNote = 'x'.repeat(EXPENSE_NOTE_MAX_LENGTH + 1);
    const errors = await validateDto(createDto({ note: longNote }));

    expect(failed(errors)).toContain('note');
  });

  it('rejects a malformed receiptMediaId', async () => {
    const errors = await validateDto(createDto({ receiptMediaId: 'nope' }));

    expect(failed(errors)).toContain('receiptMediaId');
  });

  it('accepts a well-formed receipt id (ownership is a service rule)', async () => {
    const dto = createDto({ receiptMediaId: mediaId });

    expect(await validateDto(dto)).toHaveLength(0);
  });

  it('rejects a client-sent tenant key', async () => {
    const errors = await validateDto(createDto({ userId: randomUUID() }));

    expect(failed(errors)).toContain('userId');
  });
});

describe('UpdateExpenseDto (#271)', () => {
  it('requires the target id', async () => {
    const errors = await validateDto(updateDto({ id: undefined }));

    expect(failed(errors)).toContain('id');
  });

  it('accepts a partial body and leaves absent fields undefined', async () => {
    const dto = updateDto({ amount: '1200' });

    expect(await validateDto(dto)).toHaveLength(0);
    expect(dto.amount).toBe(1200);
    expect(dto.category).toBeUndefined();
  });

  it('rejects null for every non-nullable field', async () => {
    // @IsOptional would skip null too; these fields use @ValidateIf so a null
    // can never reach a non-nullable column (or the epoch date parser).
    for (const field of ['category', 'amount', 'date', 'note']) {
      const errors = await validateDto(updateDto({ [field]: null }));

      expect(failed(errors)).toContain(field);
    }
  });

  it('accepts null to clear the receipt', async () => {
    const dto = updateDto({ receiptMediaId: null });

    expect(await validateDto(dto)).toHaveLength(0);
  });

  it('still rejects a malformed receipt id when one is sent', async () => {
    const errors = await validateDto(updateDto({ receiptMediaId: 'nope' }));

    expect(failed(errors)).toContain('receiptMediaId');
  });

  it('rejects an unknown category on update too', async () => {
    const errors = await validateDto(updateDto({ category: 'bribes' }));

    expect(failed(errors)).toContain('category');
  });
});

describe('ListExpensesDto (#271)', () => {
  it('defaults an empty query to the first page of twenty', () => {
    const dto = listDto();

    expect(dto.pageNumber).toBe(1);
    expect(dto.pageSize).toBe(20);
  });

  it('coerces page and limit from query strings', () => {
    const dto = listDto({ page: '2', limit: '10' });

    expect(dto.pageNumber).toBe(2);
    expect(dto.pageSize).toBe(10);
  });

  it('rejects a limit above the shared cap', async () => {
    const errors = await validateDto(listDto({ limit: '101' }));

    expect(failed(errors)).toContain('limit');
  });

  it('accepts the date window, category and search filters', async () => {
    const errors = await validateDto(
      listDto({
        from: '2026-12-01',
        to: '2026-12-31',
        category: 'rent',
        search: '  اجاره ',
      }),
    );

    expect(errors).toHaveLength(0);
  });

  it('rejects a malformed date bound, category or extra field', async () => {
    for (const query of [
      { from: 'not-a-date' },
      { to: 'not-a-date' },
      { category: 'bribes' },
      { userId: randomUUID() },
    ]) {
      const errors = await validateDto(listDto(query));

      expect(errors.length).toBeGreaterThan(0);
    }
  });
});
