import {
  IsBoolean,
  IsInt,
  IsUUID,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

/**
 * `POST /admin/plans/update` — the only plan fields an admin may change.
 *
 * `key` is deliberately absent: it is the stable identifier the seed data and
 * every stored subscription reference use, so re-keying a plan must not be a
 * writable field. `sortOrder` and `limits` are absent for the same reason — they
 * are the product's own pricing decision, not a copy field.
 *
 * The global pipe runs `whitelist + forbidNonWhitelisted`, so this class is
 * exact: an undeclared key is a 400. `id` travels in the body rather than in
 * the path, matching the `POST /update` route convention.
 */
export class AdminUpdatePlanDto {
  /**
   * The plan to edit. A bare `@IsUUID('all')` reports `validation.isUuid`,
   * which both locales already carry — adding a bespoke message here would
   * need a new `validation.json` key in both languages.
   */
  @IsUUID('all')
  id: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(40)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  /**
   * Toman — the unit the storefront and the seed data use, not Rial. The
   * ceiling keeps `price * 12 * 0.8` inside a 32-bit `Int` when the duration
   * rows are priced (PostgreSQL `Int` max is 2,147,483,647).
   */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(200_000_000)
  @Type(() => Number)
  price?: number;

  /**
   * Must be total, because a form or multipart body sends the key on every
   * save: anything other than boolean `true` or the string `'true'` becomes
   * `false`. Mirrors `UpdateInventoryItemDto.isActive`.
   */
  @IsOptional()
  @IsBoolean()
  @Transform(
    ({ value }: { value: unknown }) => value === true || value === 'true',
  )
  isActive?: boolean;
}
