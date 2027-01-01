import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';

/** `open` = still collectable (`paid < total`), `settled` = fully paid. */
export const DEBT_LIST_STATUSES = ['open', 'settled', 'all'] as const;

export class ListDebtDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  search?: string;

  /**
   * The CRM customer whose debts to list (the customer profile's debts tab).
   * The service also matches the customer's phone; an unknown or foreign id
   * is a 404.
   */
  @IsOptional()
  @IsUUID('all')
  customerId?: string;

  @IsOptional()
  @IsIn([...DEBT_LIST_STATUSES])
  status?: string;
}
