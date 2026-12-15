import { IsEnum, IsObject, IsOptional, IsString } from 'class-validator';
import { Address, ChannelName, MessageKind } from '../types';

export class SendMessageDto {
  @IsEnum(['sms', 'email', 'push', 'fcm'])
  channel!: ChannelName;

  @IsEnum(['otp', 'promotion', 'transactional'])
  kind!: MessageKind;

  @IsObject()
  address!: Address; // { to: string }

  @IsObject()
  payload!: Record<string, any>;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}
