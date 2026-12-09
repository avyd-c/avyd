import {
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateBy,
} from 'class-validator';
import { isAllowedPushEndpoint } from '../push-endpoint.util';

/**
 * Flat shape — a PushSubscription.toJSON() posted verbatim would 400
 * because `keys` is not a declared field. The frontend flattens it.
 */
export class SubscribePushDto {
  @IsNotEmpty()
  @ValidateBy(
    {
      name: 'isAllowedPushEndpoint',
      validator: {
        validate: (value: unknown) =>
          typeof value === 'string' && isAllowedPushEndpoint(value),
        defaultMessage: () => 'push.invalid_endpoint',
      },
    },
    { message: 'push.invalid_endpoint' },
  )
  endpoint: string;

  @IsNotEmpty()
  @IsString()
  @MinLength(16)
  @MaxLength(255)
  p256dh: string;

  @IsNotEmpty()
  @IsString()
  @MinLength(8)
  @MaxLength(255)
  auth: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  userAgent?: string;
}
