import {
  EXPENSE_AMOUNT_MAX,
  EXPENSE_CATEGORIES,
  EXPENSE_NOTE_MAX_LENGTH,
} from './expense-categories';

describe('expense categories', () => {
  it('lists every category exactly once', () => {
    expect(new Set(EXPENSE_CATEGORIES).size).toBe(EXPENSE_CATEGORIES.length);
  });

  it('uses lowercase wire codes, never dotted i18n keys', () => {
    for (const category of EXPENSE_CATEGORIES) {
      expect(category).toMatch(/^[a-z][a-z_]*$/);
    }
  });

  it('keeps the amount cap inside a PostgreSQL integer', () => {
    // The column is Int: a larger cap would let the DTO accept a value the
    // database refuses as a 500.
    expect(EXPENSE_AMOUNT_MAX).toBeGreaterThan(0);
    expect(EXPENSE_AMOUNT_MAX).toBeLessThanOrEqual(2_147_483_647);
  });

  it('caps the note at a positive length', () => {
    expect(EXPENSE_NOTE_MAX_LENGTH).toBeGreaterThan(0);
  });
});
