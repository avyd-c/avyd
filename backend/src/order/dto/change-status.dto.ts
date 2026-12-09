import {
  IsIn,
  IsInt,
  IsUUID,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ORDER_STATUSES } from '../order-status';

export class ChangeStatusDto {
  @IsNotEmpty()
  @IsUUID('all')
  orderId: string;

  @IsNotEmpty()
  @IsIn([...ORDER_STATUSES])
  to: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  /**
   * Optional prep estimate in minutes (#122). Carried on the status change
   * because that is the request where the restaurant acts — no new route.
   */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(480)
  @Type(() => Number)
  etaMinutes?: number;
}
