import { IsString, IsNotEmpty, MinLength, MaxLength } from 'class-validator';
import { DeviceInfoDto } from './device-info.dto';

export class employeeLoginDto extends DeviceInfoDto {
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
