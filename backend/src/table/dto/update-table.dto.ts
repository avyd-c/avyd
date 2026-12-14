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
import { MAX_TABLE_CAPACITY } from './create-table.dto';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** `POST /table/update`: the target id plus the fields to change. */
export class UpdateTableDto {
  @IsUUID('all')
  id: string;

  // Never pair @IsOptional with @IsNotEmpty (CONVENTIONS-backend §DTOs):
  // ValidateIf skips an absent field but still rejects '' when it is sent.
  @ValidateIf((dto: UpdateTableDto) => dto.label !== undefined)
  @IsNotEmpty({ message: 'table.label_required' })
  @IsString()
  @MaxLength(40)
  @Transform(({ value }: { value: unknown }) => trim(value))
  label?: string;

  @IsOptional()
  @IsInt({ message: 'table.capacity_invalid' })
  @Min(1, { message: 'table.capacity_invalid' })
  @Max(MAX_TABLE_CAPACITY, { message: 'table.capacity_invalid' })
  @Type(() => Number)
  capacity?: number;

  /** `false` retires the table without deleting it; `null` is rejected. */
  @ValidateIf((dto: UpdateTableDto) => dto.isActive !== undefined)
  @IsBoolean()
  isActive?: boolean;

  /**
   * `null` ungroups the table; a UUID moves it; omitted leaves it untouched.
   * The service checks the target belongs to the caller's tenant.
   */
  @IsOptional()
  @IsUUID('all')
  floorSectionId?: string | null;
}
