import {
  ArrayMinSize,
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

/**
 * One ingredient sent beside an item create/update.
 *
 * The shape mirrors `inventory/dto/recipe.dto.ts` on purpose: an item may be
 * created together with its recipe, and `MenuService` hands this straight to
 * `RecipeService.upsertRecipe`, so the two DTOs must stay structurally
 * identical even though they live in different modules.
 */
export class InlineRecipeIngredientDto {
  @IsNotEmpty()
  @IsString()
  inventoryItemId: string;

  @IsNotEmpty()
  @IsNumber()
  @Type(() => Number)
  qty: number;

  @IsNotEmpty()
  @IsString()
  unit: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  notes?: string;
}

/**
 * The optional recipe half of an item create/update.
 *
 * Nested multipart fields arrive as `recipe[ingredients][0][qty]` and are
 * reassembled by `UploadFormInterceptor`; JSON callers send the same object.
 * Omitting `recipe` entirely leaves any stored recipe untouched, which is what
 * the menu editor relies on for an item edit that does not touch ingredients.
 */
export class InlineRecipeDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => InlineRecipeIngredientDto)
  ingredients: InlineRecipeIngredientDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}
