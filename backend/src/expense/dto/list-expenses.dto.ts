import {
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { EXPENSE_CATEGORIES } from '../expense-categories';

/**
 * One page of the tenant expense ledger, optionally narrowed by an inclusive
 * date window, a category and a free-text term matched against the note.
 *
 * `from`/`to` accept a bare `YYYY-MM-DD` (the whole local day) or a full
 * ISO instant; the repository expands them with `resolveDateBound`.
 */
export class ListExpensesDto extends PaginationQueryDto {
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @IsIn([...EXPENSE_CATEGORIES], { message: 'expense.category_invalid' })
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  search?: string;
}
