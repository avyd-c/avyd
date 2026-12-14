import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

/** Blank text is "not provided"; a stored label is always trimmed. */
function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** The PostgreSQL column is a 32-bit integer; anything above this is not a table. */
export const MAX_TABLE_CAPACITY = 1_000_000;

export class CreateTableDto {
  /**
   * The human table number or name ("12", "تراس ۳"). Stored verbatim and
   * matched (case-insensitively) against an order's `table` string, so
   * `[tenant, label]` stays unique.
   */
  @IsNotEmpty({ message: 'table.label_required' })
  @IsString()
  @MaxLength(40)
  @Transform(({ value }: { value: unknown }) => trim(value))
  label: string;

  /**
   * How many guests the table seats. A positive integer, checked again in the
   * service because the DTO is not the only caller.
   */
  @IsInt({ message: 'table.capacity_invalid' })
  @Min(1, { message: 'table.capacity_invalid' })
  @Max(MAX_TABLE_CAPACITY, { message: 'table.capacity_invalid' })
  @Type(() => Number)
  capacity: number;

  /**
   * Omitted means active. `ValidateIf` (not `IsOptional`) so an explicit
   * `null` still fails `@IsBoolean` instead of reaching Prisma.
   */
  @ValidateIf((dto: CreateTableDto) => dto.isActive !== undefined)
  @IsBoolean()
  isActive?: boolean;

  /**
   * Optional grouping. Must be a floor section of the caller's own tenant,
   * otherwise the service answers 404 (`table.floor_section_not_found`).
   */
  @IsOptional()
  @IsUUID('all')
  floorSectionId?: string;
}
