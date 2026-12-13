import {
  IsBoolean,
  IsIn,
  IsString,
  IsUUID,
  IsOptional,
  MaxLength,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import {
  UpdateUserInfoDto,
  blankStringToAbsent,
} from 'src/user/dto/update-user-info.dto';

/**
 * Trim the reason and treat an all-blank value as absent.
 *
 * `@IsOptional()` skips validation only for `null`/`undefined`, so an empty
 * string would otherwise reach `@MaxLength` and land in the audit row as
 * `reason: ''`. Trimming first keeps the audit entry to the reason the admin
 * meant, without the surrounding whitespace. Only strings are affected.
 */
export function trimStringToAbsent(params: { value: unknown }): unknown {
  if (typeof params.value !== 'string') return params.value;
  const trimmed = params.value.trim();
  return trimmed === '' ? undefined : trimmed;
}

/**
 * `POST /admin/user/:id`. Inherits every validator of `UpdateUserInfoDto`, and
 * then adds the fields only an admin may touch: role, active flag, the
 * deactivation reason, the linked plan and its date window. The global pipe
 * runs `whitelist + forbidNonWhitelisted`, so an undeclared key stays a 400.
 *
 * `role` and `isActive` are deliberately NOT in the user-facing DTO, so a
 * normal user cannot request them at all.
 */
export class AdminUpdateUserDto extends UpdateUserInfoDto {
  @IsOptional()
  @IsIn(['user', 'admin'])
  @Transform(blankStringToAbsent)
  role?: 'user' | 'admin';

  @IsOptional()
  @IsBoolean()
  @Transform(
    ({ value }: { value: unknown }) => value === true || value === 'true',
  )
  isActive?: boolean;

  /**
   * Why the account is being deactivated (or edited). Optional in the DTO
   * because "required" only applies to the active → inactive switch, which
   * needs the current row: `AdminService.updateUser` enforces that rule before
   * the write. Audit metadata only — it is never stored on the user row.
   */
  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'admin.deactivation_reason_too_long' })
  @Transform(trimStringToAbsent)
  reason?: string;

  @IsOptional()
  @IsUUID('all')
  @Transform(blankStringToAbsent)
  currentPlan?: string;

  @IsOptional()
  @Type(() => Date)
  subscriptionStartDate?: Date;

  @IsOptional()
  @Type(() => Date)
  subscriptionEndDate?: Date;
}
