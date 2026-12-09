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
import { User } from 'src/common/decorators/User';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { CreateItemDto } from '../dto/create-item.dto';
import { UploadForm } from 'src/upload/decorators/upload-form.decorator';
import { UpdateItemDto } from '../dto/update-item.dto';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ResponseFactory } from 'src/common/response/response.factory';
import { ItemIdParamDto } from '../dto/id-param.dto';

@Controller('/item')
export class ItemController {
  constructor(
    private readonly menuService: MenuService,
    private readonly results: ResponseFactory,
  ) {}

  @Post('/create')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  @UploadForm('./uploads/menus/categories/items')
  async createItem(
    @Body() dto: CreateItemDto,
    @User() { userId }: payloadType,
  ) {
    const data = await this.menuService.createItem(userId, dto);
    return this.results.message(data, 'menu.item_created');
  }

  @Post('/update')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  @UploadForm('./uploads/menus/categories/items')
  async updateItem(
    @Body() dto: UpdateItemDto,
    @User() { userId }: payloadType,
  ) {
    const data = await this.menuService.updateItem(userId, dto);
    return this.results.message(data, 'menu.item_updated');
  }

  @Delete('/:id')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async deleteItem(
    @Param() params: ItemIdParamDto,
    @User() { userId }: payloadType,
  ) {
    const data = await this.menuService.deleteItem(params.id, userId);
    return this.results.message(data, 'menu.item_deleted');
  }
}
