import {
  IsBoolean,
  IsEmail,
  IsNotEmpty,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { Transform } from 'class-transformer';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/**
 * Edits one supplier of the tenant (#204). The id is the target; every other
 * field is optional and an omitted one stays untouched.
 *
 * Optional fields use `ValidateIf` (never `IsOptional`) so an explicit `null`
 * still fails its type check instead of reaching a non-nullable column as a
 * generic 500. `email: null` is the one deliberate clear: it empties the
 * stored address (the column is a non-null string defaulting to "").
 */
export class UpdateSupplierDto {
  @IsUUID('all')
  id: string;

  @ValidateIf((dto: UpdateSupplierDto) => dto.name !== undefined)
  @IsNotEmpty()
  @IsString()
  @MaxLength(120)
  @Transform(({ value }: { value: unknown }) => trim(value))
  name?: string;

  @ValidateIf((dto: UpdateSupplierDto) => dto.phone !== undefined)
  @IsString()
  @MaxLength(30)
  phone?: string;

  @ValidateIf(
    (dto: UpdateSupplierDto) => dto.email !== undefined && dto.email !== null,
  )
  @IsEmail()
  @MaxLength(120)
  email?: string | null;

  @ValidateIf((dto: UpdateSupplierDto) => dto.address !== undefined)
  @IsString()
  @MaxLength(300)
  address?: string;

  @ValidateIf((dto: UpdateSupplierDto) => dto.notes !== undefined)
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ValidateIf((dto: UpdateSupplierDto) => dto.isActive !== undefined)
  @IsBoolean()
  isActive?: boolean;
}
