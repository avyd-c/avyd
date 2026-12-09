import {
  IsBoolean,
  IsDateString,
  IsOptional,
  IsString,
  IsUUID,
  MinLength,
  MaxLength,
} from 'class-validator';

export class CreateCashRegisterDto {
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  location?: string;
}

export class UpdateCashRegisterDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  location?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

/** `POST /cash-register/update` sends the target row in the body. */
export class UpdateCashRegisterBodyDto extends UpdateCashRegisterDto {
  @IsUUID('all')
  id: string;
}

/** Route param for `GET /cash-register/:id/report` and `DELETE /cash-register/:id`. */
export class CashRegisterIdParamDto {
  @IsUUID('all')
  id: string;
}

export class CashRegisterReportQueryDto {
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}
