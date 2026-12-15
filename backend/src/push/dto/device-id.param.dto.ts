import { IsNotEmpty, IsUUID } from 'class-validator';

/**
 * Path id of a registered device. The id is what registration returned, so the
 * FCM token itself never has to travel again after it was registered.
 */
export class DeviceIdParamDto {
  @IsNotEmpty()
  @IsUUID('all')
  id: string;
}
