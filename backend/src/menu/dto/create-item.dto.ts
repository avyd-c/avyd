import {
  IsArray,
  IsBoolean,
  IsUUID,
  IsNotEmpty,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  ArrayMaxSize,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { ItemTranslationDto } from './translation.dto';
import { ItemOptionGroupDto } from './item-option-group.dto';
import { InlineRecipeDto } from './inline-recipe.dto';

export class CreateItemDto {
  @IsNotEmpty()
  @IsUUID('all')
  categoryId: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(80)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  description: string;

  @IsNotEmpty()
  @IsNumber()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  price: number;

  @IsNotEmpty()
  @IsBoolean()
  available: boolean;

  /**
   * The item's single image as a repo-relative upload path, e.g.
   * `./uploads/menus/categories/items/<uuid>.jpg` — never a public URL.
   *
   * Optional: the AI assistant cannot upload a file, so an item it creates has
   * none until the owner adds one. Absent is stored as `''`.
   */
  @IsOptional()
  @IsString()
  image?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(8)
  @ValidateNested({ each: true })
  @Type(() => ItemTranslationDto)
  translations?: ItemTranslationDto[];

  /**
   * Single-select option groups (e.g. Size, Extras). At most 10 groups per
   * item. When present on update it REPLACES the whole array outright (same
   * as translations); omit it to keep the stored groups. Absent means a
   * legacy item with no options.
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => ItemOptionGroupDto)
  optionGroups?: ItemOptionGroupDto[];

  /**
   * Optional recipe written together with the item, so an owner never leaves
   * the «ساخت آیتم» form to define ingredients. Omit it for an item that has no
   * recipe; an empty or absent recipe writes nothing.
   */
  @IsOptional()
  @ValidateNested()
  @Type(() => InlineRecipeDto)
  recipe?: InlineRecipeDto;
}
