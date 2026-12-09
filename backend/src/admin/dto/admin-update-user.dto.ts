import { IsBoolean, IsIn, IsUUID, IsOptional } from 'class-validator';
import { Transform, Type } from 'class-transformer';
import {
  UpdateUserInfoDto,
  blankStringToAbsent,
} from 'src/user/dto/update-user-info.dto';

/**
 * `POST /admin/user/:id`. Inherits every validator of `UpdateUserInfoDto`, and
 * then adds the fields only an admin may touch: role, active flag, the linked
 * plan and its date window. The global pipe runs `whitelist +
 * forbidNonWhitelisted`, so an undeclared key stays a 400.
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
