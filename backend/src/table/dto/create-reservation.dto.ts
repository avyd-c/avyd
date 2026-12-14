import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  registerDecorator,
} from 'class-validator';
import type { ValidationArguments, ValidationOptions } from 'class-validator';
import { MAX_TABLE_CAPACITY } from './create-table.dto';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

/**
 * `endsAt` must be strictly after `startsAt`.
 *
 * A cross-field rule is not expressible with the built-in decorators, and the
 * two reservation date DTOs are its only users, so the constraint lives here
 * rather than in `common/`. When `startsAt` is absent (a partial update) there
 * is nothing to compare and the check passes; the service re-checks the merged
 * window either way.
 */
export function IsAfterStart(
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return (target: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isAfterStart',
      target: target.constructor,
      propertyName: propertyName as string,
      options: validationOptions,
      validator: {
        validate(value: unknown, args: ValidationArguments): boolean {
          const startsAt = (args.object as { startsAt?: unknown }).startsAt;
          if (startsAt === undefined) return true;
          if (typeof value !== 'string' || typeof startsAt !== 'string') {
            return false;
          }
          const end = new Date(value).getTime();
          const start = new Date(startsAt).getTime();
          return Number.isFinite(end) && Number.isFinite(start) && end > start;
        },
        defaultMessage(): string {
          return 'table.reservation_time_invalid';
        },
      },
    });
  };
}

export class CreateReservationDto {
  /** The table being booked; it must belong to the caller's tenant. */
  @IsUUID('all')
  tableId: string;

  @IsNotEmpty({ message: 'table.customer_name_required' })
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) => trim(value))
  customerName: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  @Transform(({ value }: { value: unknown }) => trim(value))
  customerPhone?: string;

  /** ISO 8601 instant the booking starts. */
  @IsDateString({}, { message: 'table.reservation_time_invalid' })
  startsAt: string;

  /** ISO 8601 instant the booking ends; strictly after `startsAt`. */
  @IsDateString({}, { message: 'table.reservation_time_invalid' })
  @IsAfterStart({ message: 'table.reservation_time_invalid' })
  endsAt: string;

  @IsInt({ message: 'table.reservation_party_size_invalid' })
  @Min(1, { message: 'table.reservation_party_size_invalid' })
  @Max(MAX_TABLE_CAPACITY, { message: 'table.reservation_party_size_invalid' })
  @Type(() => Number)
  partySize: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) => trim(value))
  notes?: string;
}
