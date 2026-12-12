import {
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { normalizeIranPhone } from '../../common/utils/phone';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class CreateCustomerDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) => trim(value))
  name: string;

  /**
   * Stored in the one canonical form (`09` + 9 digits), the same form every
   * login/signup endpoint uses, so a customer resolved from an order phone and
   * one typed here can never become two rows.
   */
  @IsNotEmpty()
  @Transform(({ value }: { value: unknown }) => normalizeIranPhone(value))
  @Matches(/^09\d{9}$/, { message: 'user.phone_invalid' })
  phone: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Transform(({ value }: { value: unknown }) => trim(value))
  notes?: string;

  /**
   * Free-form CRM preferences (tags, allergies, favourite items). Stored as
   * JSON; keys are not validated, so the shape stays owned by the client.
   * `null` stores no preferences (SQL NULL), the same state an update clears.
   */
  @IsOptional()
  @IsObject()
  preferences?: Record<string, unknown> | null;
}
