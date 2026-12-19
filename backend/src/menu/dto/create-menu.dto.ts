import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { MENU_THEMES } from '../menu-themes';
import { MENU_ACCENT_INPUTS, MENU_CARD_STYLE_INPUTS } from '../menu-appearance';
import { MENU_LANGUAGES } from '../menu-languages';
import { MenuTranslationDto } from './translation.dto';

export class CreateMenuDto {
  @IsNotEmpty()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  name: string;

  /**
   * Optional: the AI assistant cannot upload a file, so a menu it creates has
   * none until the owner adds one. Absent is stored as `''`.
   */
  @IsOptional()
  @IsString()
  image?: string;

  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(60)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'menu.invalid_slug',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  slug?: string;

  @IsOptional()
  @IsString()
  @IsIn(MENU_THEMES as unknown as string[])
  theme?: string;

  @IsOptional()
  @IsString()
  @IsIn(MENU_ACCENT_INPUTS as unknown as string[])
  accent?: string;

  @IsOptional()
  @IsString()
  @IsIn(MENU_CARD_STYLE_INPUTS as unknown as string[])
  cardStyle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  description?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @IsString({ each: true })
  @IsIn(MENU_LANGUAGES as unknown as string[], { each: true })
  languages?: string[];

  @IsOptional()
  @IsString()
  @IsIn(MENU_LANGUAGES as unknown as string[])
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  defaultLanguage?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @ValidateNested({ each: true })
  @Type(() => MenuTranslationDto)
  translations?: MenuTranslationDto[];
}
