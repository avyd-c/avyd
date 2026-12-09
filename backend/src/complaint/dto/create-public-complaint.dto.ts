import { Transform } from 'class-transformer';
import {
  IsIn,
  IsUUID,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { COMPLAINT_TYPES } from '../complaint-status';

function trim(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

export class CreatePublicComplaintDto {
  /** Public menu slug the complaint is filed against. */
  @IsNotEmpty()
  @IsString()
  @MaxLength(120)
  @Transform(({ value }: { value: unknown }) => trim(value))
  slug: string;

  @IsIn([...COMPLAINT_TYPES])
  type: string;

  @IsNotEmpty()
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  @Transform(({ value }: { value: unknown }) => trim(value))
  text: string;

  /** Optional caller contact. Absent means no callback is expected. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Transform(({ value }: { value: unknown }) => trim(value))
  contact?: string;

  /** Optional reference to the order the complaint is about. */
  @IsOptional()
  @IsUUID('all')
  orderId?: string;
}
