import { IsOptional, IsString, IsNotEmpty } from 'class-validator';

export class VerifyPaymentDto {
  @IsString()
  @IsNotEmpty()
  authority: string;

  @IsOptional()
  @IsString()
  status?: string;
}
