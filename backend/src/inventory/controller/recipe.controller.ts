import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { User } from 'src/common/decorators/User';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from 'src/common/response/response.factory';
import { RecipeService } from '../services/recipe.service';
import { ConsumeSaleDto, UpsertRecipeDto } from '../dto/recipe.dto';
import { RecipeCostQueryDto } from '../dto/inventory-query.dto';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';

@Controller('/recipe')
export class RecipeController {
  constructor(
    private readonly recipeService: RecipeService,
    private readonly results: ResponseFactory,
  ) {}

  @Post('/upsert')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async upsertRecipe(
    @Body() dto: UpsertRecipeDto,
    @User() { userId }: payloadType,
  ) {
    const data = await this.recipeService.upsertRecipe(userId, dto);
    return this.results.message(data, 'inventory.recipe_upserted');
  }

  @Get('/menu-item/:menuItemId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async getRecipe(
    @Param('menuItemId') menuItemId: string,
    @User() { userId }: payloadType,
  ) {
    return this.results.data(
      await this.recipeService.getRecipeByMenuItem(userId, menuItemId),
    );
  }

  @Get('/menu-item/:menuItemId/cost')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async getRecipeCost(
    @Param('menuItemId') menuItemId: string,
    @Query() query: RecipeCostQueryDto,
    @User() { userId }: payloadType,
  ) {
    return this.results.data(
      await this.recipeService.getRecipeCost(
        userId,
        menuItemId,
        query.quantityOrDefault,
      ),
    );
  }

  @Get('/menu-item/:menuItemId/versions')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async getVersions(
    @Param('menuItemId') menuItemId: string,
    @User() { userId }: payloadType,
  ) {
    const versions = await this.recipeService.getVersions(userId, menuItemId);
    return this.results.data({ versions, total: versions.length });
  }

  @Post('/sale-consume')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async consumeSale(
    @Body() dto: ConsumeSaleDto,
    @User() { userId }: payloadType,
  ) {
    const data = await this.recipeService.consumeSale(userId, dto);
    return this.results.message(data, 'inventory.sale_consumed');
  }

  @Delete('/menu-item/:menuItemId')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async deleteRecipe(
    @Param('menuItemId') menuItemId: string,
    @User() { userId }: payloadType,
  ) {
    const data = await this.recipeService.deleteRecipe(userId, menuItemId);
    return this.results.message(data, 'inventory.recipe_deleted');
  }
}
