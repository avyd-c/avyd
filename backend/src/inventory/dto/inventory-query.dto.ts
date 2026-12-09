import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import {
  PROPOSAL_STATUSES,
  TRANSACTION_TYPES,
  type ProposalStatus,
} from '../inventory.constants';
import { PaginationQueryDto } from 'src/common/dto/pagination.dto';

export class ListItemsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsBoolean()
  @Transform(
    ({ value }: { value: unknown }) => value === true || value === 'true',
  )
  lowStock?: boolean;

  @IsOptional()
  @IsBoolean()
  @Transform(
    ({ value }: { value: unknown }) => value === true || value === 'true',
  )
  includeInactive?: boolean;
}

export class ListTransactionsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  itemId?: string;

  @IsOptional()
  @IsString()
  @IsIn(TRANSACTION_TYPES as unknown as string[])
  type?: (typeof TRANSACTION_TYPES)[number];
}

export class ListProposalsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @IsIn(PROPOSAL_STATUSES as unknown as string[])
  status?: ProposalStatus;
}

export class ExpiringQueryDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  @Type(() => Number)
  days?: number;

  /** The controller default when the caller omits `days`. */
  get daysOrDefault(): number {
    return this.days ?? 30;
  }
}

export class RecipeCostQueryDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  quantity?: number;

  /** The controller default when the caller omits `quantity`. */
  get quantityOrDefault(): number {
    return this.quantity ?? 1;
  }
}
