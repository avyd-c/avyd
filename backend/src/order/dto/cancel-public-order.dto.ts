import {
  IsUUID,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CancelPublicOrderDto {
  @IsNotEmpty()
  @IsUUID('all')
  orderId: string;

  @IsNotEmpty()
  @IsString()
  cancelToken: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
