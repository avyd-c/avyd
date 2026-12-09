import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { MESSAGE_KINDS } from './message-kind';

export class CreateMessageDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(120)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  title: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(2000)
  body: string;

  @IsOptional()
  @IsIn([...MESSAGE_KINDS])
  kind?: string;
}
