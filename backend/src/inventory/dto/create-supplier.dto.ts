import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Transform } from 'class-transformer';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/**
 * A new supplier of the tenant (#204). `name` is the only required field and
 * is unique per business; the rest is contact detail the owner may fill in
 * later.
 */
export class CreateSupplierDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(120)
  @Transform(({ value }: { value: unknown }) => trim(value))
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  /** `null`/omitted stores the empty string, so a field can be cleared. */
  @IsOptional()
  @IsEmail()
  @MaxLength(120)
  email?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}
