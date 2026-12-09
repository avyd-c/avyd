import {
  IsString,
  MinLength,
  MaxLength,
  Matches,
  IsOptional,
  IsBoolean,
  IsArray,
  IsUUID,
} from 'class-validator';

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
