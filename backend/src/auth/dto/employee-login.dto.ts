import { IsString, IsNotEmpty, MinLength, MaxLength } from 'class-validator';

export class employeeLoginDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(3)
  @MaxLength(32)
  username: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(6)
  password: string;
}
