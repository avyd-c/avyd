import { IsNotEmpty, Length, IsOptional } from 'class-validator';

export class SetPasswordDto {
  @IsOptional()
  password?: string;

  @IsNotEmpty()
  @Length(6, 50)
  newPassword: string;
}
