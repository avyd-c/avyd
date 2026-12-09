import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { MENU_LANGUAGES } from '../menu-languages';

function trimLower(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

export class MenuTranslationDto {
  @IsNotEmpty()
  @IsString()
  @IsIn(MENU_LANGUAGES as unknown as string[])
  @Transform(({ value }: { value: unknown }) => trimLower(value))
  lang: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  description?: string;
}

export class CategoryTranslationDto {
  @IsNotEmpty()
  @IsString()
  @IsIn(MENU_LANGUAGES as unknown as string[])
  @Transform(({ value }: { value: unknown }) => trimLower(value))
  lang: string;

  @IsNotEmpty()
  @IsString()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  name: string;
}

export class ItemTranslationDto {
  @IsNotEmpty()
  @IsString()
  @IsIn(MENU_LANGUAGES as unknown as string[])
  @Transform(({ value }: { value: unknown }) => trimLower(value))
  lang: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  description?: string;
}
