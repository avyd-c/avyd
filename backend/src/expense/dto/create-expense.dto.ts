import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import {
  EXPENSE_AMOUNT_MAX,
  EXPENSE_CATEGORIES,
  EXPENSE_NOTE_MAX_LENGTH,
} from '../expense-categories';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class CreateExpenseDto {
  /** One of `EXPENSE_CATEGORIES`; an unknown code is a 400. */
  @IsIn([...EXPENSE_CATEGORIES], { message: 'expense.category_invalid' })
  category: string;

  /**
   * Positive whole number in the app money unit (Toman) — never Rial, never a
   * decimal. `@Type` is required: a JSON body can still send the number as a
   * string, and every numeric input in this codebase is coerced explicitly.
   */
  @IsInt()
  @Min(1, { message: 'expense.amount_invalid' })
  @Max(EXPENSE_AMOUNT_MAX, { message: 'expense.amount_invalid' })
  @Type(() => Number)
  amount: number;

  /** ISO 8601 instant or `YYYY-MM-DD` day; stored as the UTC instant it parses to. */
  @IsDateString({}, { message: 'expense.date_invalid' })
  date: string;

  @IsOptional()
  @IsString()
  @MaxLength(EXPENSE_NOTE_MAX_LENGTH)
  @Transform(({ value }: { value: unknown }) => trim(value))
  note?: string;

  /** Optional receipt from the owner's media library; ownership is checked in the service. */
  @IsOptional()
  @IsUUID('all')
  receiptMediaId?: string;
}
