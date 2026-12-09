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
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ItemTranslationDto } from './translation.dto';
import { ItemOptionGroupDto } from './item-option-group.dto';
import { InlineRecipeDto } from './inline-recipe.dto';

export class UpdateItemDto {
  @IsNotEmpty()
  @IsUUID('all')
  itemId: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsNumber()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  price?: number;

  @IsOptional()
  @IsBoolean()
  available?: boolean;

  /**
   * The item's single image as a repo-relative upload path, e.g.
   * `./uploads/menus/categories/items/<uuid>.jpg`.
   *
   * Omit the field to keep the stored image. Send the current path back
   * verbatim to keep it as well. Attach a multipart file part named `image` to
   * replace it — the interceptor rewrites the field to the new path and the
   * repository deletes the old file when the path differs. There is no way to
   * clear the image: an empty string counts as "no image supplied".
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
   * Single-select option groups. When present it REPLACES the whole array
   * outright (same as translations); omit it to keep the stored groups.
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => ItemOptionGroupDto)
  optionGroups?: ItemOptionGroupDto[];

  /**
   * Optional recipe replacement written together with the item. Omit it to
   * leave the stored recipe (and its version history) alone; send ingredients
   * to create the next version in the same request.
   */
  @IsOptional()
  @ValidateNested()
  @Type(() => InlineRecipeDto)
  recipe?: InlineRecipeDto;
}
