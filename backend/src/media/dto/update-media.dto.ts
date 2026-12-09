import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

export class UpdateMediaDto {
  @IsUUID('all')
  id!: string;

  /**
   * One flat label (same rule as create): rejects '/', '.', spaces and
   * separators, so a folder can never become a path.
   */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Matches(/^[\p{L}\p{N}_-]+$/u)
  folder?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  tags?: string[];
}
