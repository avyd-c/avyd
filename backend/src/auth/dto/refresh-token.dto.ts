import { IsNotEmpty } from 'class-validator';

export class refreshTokenDto {
  @IsNotEmpty()
  userId: string;

  @IsNotEmpty()
  refreshToken: string;
}
