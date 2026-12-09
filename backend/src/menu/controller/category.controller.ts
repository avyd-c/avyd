import {
  Body,
  Controller,
  Delete,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { MenuService } from '../services/menu.service';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { Roles } from 'src/auth/decorators/roles.decorator';
import { CreateCategoryDto } from '../dto/create-category.dto';
import { User } from 'src/common/decorators/User';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { UpdateCategoryDto } from '../dto/update-category.dto';
import { UploadForm } from 'src/upload/decorators/upload-form.decorator';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ResponseFactory } from 'src/common/response/response.factory';
import { CategoryIdParamDto } from '../dto/id-param.dto';

@Controller('/category')
export class CategoryController {
  constructor(
    private readonly menuService: MenuService,
    private readonly results: ResponseFactory,
  ) {}

  @Post('/create')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  @UploadForm('./uploads/menus/categories')
  async createCategory(
    @Body() dto: CreateCategoryDto,
    @User() { userId }: payloadType,
  ) {
    const data = await this.menuService.createCategory(userId, dto);
    return this.results.message(data, 'menu.category_created');
  }

  @Post('/update')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  @UploadForm('./uploads/menus/categories')
  async updateCategory(
    @Body() dto: UpdateCategoryDto,
    @User() { userId }: payloadType,
  ) {
    const data = await this.menuService.updateCategory(userId, dto);
    return this.results.message(data, 'menu.category_updated');
  }

  @Delete('/:id')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async deleteCategory(
    @Param() params: CategoryIdParamDto,
    @User() { userId }: payloadType,
  ) {
    const data = await this.menuService.deleteCategory(params.id, userId);
    return this.results.message(data, 'menu.category_deleted');
  }
}
