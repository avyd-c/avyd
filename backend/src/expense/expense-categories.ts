/**
 * The expense categories the ledger accepts (#271).
 *
 * A category is an opaque wire code, not an i18n key: the clients map it to
 * their own label. The column is a plain `String`, so this list is the only
 * authority on what a category is and adding one never needs a migration.
 *
 * No TypeScript `enum` (the repo-wide rule): a const array plus the derived
 * union feeds both `@IsIn` in the DTO and the Prisma write.
 */
export const EXPENSE_CATEGORIES = [
  'rent',
  'utilities',
  'supplies',
  'salaries',
  'marketing',
  'other',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

/** Largest accepted amount, in the app money unit (Toman). */
export const EXPENSE_AMOUNT_MAX = 1_000_000_000;

/** Note length cap shared by create and update. */
export const EXPENSE_NOTE_MAX_LENGTH = 1000;
