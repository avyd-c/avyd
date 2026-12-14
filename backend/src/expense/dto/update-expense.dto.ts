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
  ValidateIf,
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

/**
 * Partial update of one owned expense. `id` names the target row (the update
 * DTO convention); every other field is optional and absent means untouched.
 *
 * `receiptMediaId: null` clears the receipt, an id replaces it. Every other
 * field is non-nullable, so it uses `@ValidateIf(... !== undefined)` rather
 * than `@IsOptional`: class-validator's `@IsOptional` also skips `null`, which
 * would let a null reach Prisma on a non-nullable column (a generic 500) or be
 * read as the epoch by the date parser.
 */
export class UpdateExpenseDto {
  @IsUUID('all')
  id: string;

  @ValidateIf((dto: UpdateExpenseDto) => dto.category !== undefined)
  @IsIn([...EXPENSE_CATEGORIES], { message: 'expense.category_invalid' })
  category?: string;

  @ValidateIf((dto: UpdateExpenseDto) => dto.amount !== undefined)
  @IsInt()
  @Min(1, { message: 'expense.amount_invalid' })
  @Max(EXPENSE_AMOUNT_MAX, { message: 'expense.amount_invalid' })
  @Type(() => Number)
  amount?: number;

  @ValidateIf((dto: UpdateExpenseDto) => dto.date !== undefined)
  @IsDateString({}, { message: 'expense.date_invalid' })
  date?: string;

  @ValidateIf((dto: UpdateExpenseDto) => dto.note !== undefined)
  @IsString()
  @MaxLength(EXPENSE_NOTE_MAX_LENGTH)
  @Transform(({ value }: { value: unknown }) => trim(value))
  note?: string;

  @IsOptional()
  @IsUUID('all')
  receiptMediaId?: string | null;
}
