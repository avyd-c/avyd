import {
  IsBoolean,
  IsEmail,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { normalizeIranPhone } from '../../common/utils/phone';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class UpdateCustomerDto {
  @IsNotEmpty()
  @IsUUID('all')
  id: string;

  // Never pair @IsOptional with @IsNotEmpty (CONVENTIONS-backend §DTOs):
  // ValidateIf skips an absent field but still rejects '' and null when the
  // field is sent.
  @ValidateIf((dto: UpdateCustomerDto) => dto.name !== undefined)
  @IsNotEmpty()
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) => trim(value))
  name?: string;

  /** Same canonical form and rule as `CreateCustomerDto.phone`. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => normalizeIranPhone(value))
  @Matches(/^09\d{9}$/, { message: 'user.phone_invalid' })
  phone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Transform(({ value }: { value: unknown }) => trim(value))
  notes?: string;

  /** #209: `null` clears the stored address; a string replaces it. */
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  @Transform(({ value }: { value: unknown }) => trim(value))
  email?: string | null;

  /** #209: marketing consent; true suppresses every campaign to this row. */
  @IsOptional()
  @IsBoolean()
  marketingOptOut?: boolean;

  /** `null` clears the stored preferences; an object replaces them. */
  @IsOptional()
  @IsObject()
  preferences?: Record<string, unknown> | null;
}
