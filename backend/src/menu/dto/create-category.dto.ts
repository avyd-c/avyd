import {
  ArrayMaxSize,
  IsArray,
  IsUUID,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CategoryTranslationDto } from './translation.dto';

export class CreateCategoryDto {
  @IsNotEmpty()
  @IsUUID('all')
  menuId: string;

  @IsNotEmpty()
  @IsString()
  name: string;

  /** Optional — see the note on `CreateMenuDto.image`. Absent is stored as `''`. */
  @IsOptional()
  @IsString()
  image?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @ValidateNested({ each: true })
  @Type(() => CategoryTranslationDto)
  translations?: CategoryTranslationDto[];
}
