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

export class RecipeIngredientDto {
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

export class UpsertRecipeDto {
  @IsNotEmpty()
  @IsString()
  menuItemId: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => RecipeIngredientDto)
  ingredients: RecipeIngredientDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class ConsumeSaleDto {
  @IsNotEmpty()
  @IsString()
  menuItemId: string;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  quantity?: number;
}
