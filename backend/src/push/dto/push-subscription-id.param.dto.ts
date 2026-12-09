import { IsUUID, IsNotEmpty } from 'class-validator';

export class PushSubscriptionIdParamDto {
  @IsNotEmpty()
  @IsUUID('all')
  id: string;
}
