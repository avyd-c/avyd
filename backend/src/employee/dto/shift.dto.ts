import {
  IsString,
  IsOptional,
  IsUUID,
  IsDateString,
  MaxLength,
  IsInt,
  Max,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class ClockInDto {
  @IsUUID('all')
  cashRegisterId: string;

  /**
   * Employee clock-in: the caller is the employee — the controller
   * overwrites this with the token identity, so a body value is ignored.
   * Owner self open: absent or null — the shift is created with
   * `employeeId` null. An explicit employee UUID opens a shift for that
   * owned, active employee.
   */
  @IsOptional()
  @IsUUID('all')
  employeeId?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  @Type(() => Number)
  openingCash?: number;
}

export class ClockOutDto {
  @IsUUID('all')
  shiftId: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  @Type(() => Number)
  closingCash?: number;
}

/** `GET /shift/` filters. */
export class ShiftListQueryDto {
  @IsOptional()
  @IsUUID('all')
  employeeId?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}

/** `GET /shift/performance` window. */
export class ShiftPerformanceQueryDto {
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}

/** `GET /shift/report` filters. */
export class ShiftReportQueryDto {
  @IsOptional()
  @IsUUID('all')
  cashRegisterId?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}

/** Route param for `GET /shift/:id`. */
export class ShiftIdParamDto {
  @IsUUID('all')
  id: string;
}
