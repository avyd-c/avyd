import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { MAX_TABLE_CAPACITY } from './create-table.dto';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/** A walk-in party joining the queue; the row starts as `waiting`. */
export class CreateWaitlistEntryDto {
  @IsNotEmpty({ message: 'table.customer_name_required' })
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) => trim(value))
  customerName: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  @Transform(({ value }: { value: unknown }) => trim(value))
  customerPhone?: string;

  @IsInt({ message: 'table.reservation_party_size_invalid' })
  @Min(1, { message: 'table.reservation_party_size_invalid' })
  @Max(MAX_TABLE_CAPACITY, { message: 'table.reservation_party_size_invalid' })
  @Type(() => Number)
  partySize: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) => trim(value))
  notes?: string;
}
