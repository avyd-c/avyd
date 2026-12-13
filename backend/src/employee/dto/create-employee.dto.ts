import {
  IsString,
  MinLength,
  MaxLength,
  Matches,
  IsOptional,
  IsBoolean,
  IsArray,
  IsUUID,
  IsIn,
  ArrayMaxSize,
} from 'class-validator';
import {
  EMPLOYEE_CAPABILITIES,
  type EmployeeCapability,
} from '../employee-capabilities';

/** No employee can hold more codes than the vocabulary defines. */
const MAX_PERMISSIONS = EMPLOYEE_CAPABILITIES.length;

export class CreateEmployeeDto {
  @IsString()
  @MinLength(3)
  @MaxLength(32)
  @Matches(/^[a-z0-9_.-]+$/, { message: 'employee.username_invalid' })
  username: string;

  @IsString()
  @MinLength(6)
  @MaxLength(128)
  password: string;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  position?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  cashRegisterIds?: string[];

  /**
   * Capabilities this employee may exercise (#257). Omitted means none:
   * `position` is a label, this is the authorization grant.
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_PERMISSIONS)
  @IsIn(EMPLOYEE_CAPABILITIES as unknown as string[], {
    each: true,
    message: 'employee.invalid_capability',
  })
  permissions?: EmployeeCapability[];
}

export class UpdateEmployeeDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  position?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MinLength(6)
  @MaxLength(128)
  password?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  cashRegisterIds?: string[];

  /** Replaces the whole grant; omitted leaves the stored codes untouched. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_PERMISSIONS)
  @IsIn(EMPLOYEE_CAPABILITIES as unknown as string[], {
    each: true,
    message: 'employee.invalid_capability',
  })
  permissions?: EmployeeCapability[];
}

/** `POST /employee/update` sends the target row in the body. */
export class UpdateEmployeeBodyDto extends UpdateEmployeeDto {
  @IsUUID('all')
  id: string;
}

/** Route param for `GET /employee/:id` and `DELETE /employee/:id`. */
export class EmployeeIdParamDto {
  @IsUUID('all')
  id: string;
}
