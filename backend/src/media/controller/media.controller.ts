import {
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Body,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { Roles } from 'src/auth/decorators/roles.decorator';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { User } from 'src/common/decorators/User';
import { UploadForm } from 'src/upload/decorators/upload-form.decorator';
import { ResponseFactory } from 'src/common/response/response.factory';
import { CreateMediaDto } from '../dto/create-media.dto';
import { DeleteManyMediaDto } from '../dto/delete-many-media.dto';
import { ListMediaQueryDto } from '../dto/list-media-query.dto';
import { UpdateMediaDto } from '../dto/update-media.dto';
import { MediaIdParamDto } from '../dto/media-id.param.dto';
import { MediaService } from '../services/media.service';

// Every route here is authenticated: media files belong to one restaurant, so
// there is no public read. Authorization is delegated to the service — this
// controller only forwards `userId` and never compares an owner itself.
@Controller('/media')
export class MediaController {
  constructor(
    private readonly mediaService: MediaService,
    private readonly results: ResponseFactory,
  ) {}

  @Post('/create')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  @UploadForm('./uploads/media')
  async create(@Body() dto: CreateMediaDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.mediaService.create(ownerId, dto);
    return this.results.message(data, 'media.created');
  }

  @Get('/stats')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async stats(@User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.mediaService.stats(ownerId);
    return this.results.data(data);
  }

  @Get('/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async getOne(@Param() params: MediaIdParamDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.mediaService.getOne(ownerId, params.id);
    return this.results.data(data);
  }

  @Get('/')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async list(@Query() query: ListMediaQueryDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const { items, total } = await this.mediaService.list(ownerId, query);
    return this.results.paginated(
      items,
      query.pageNumber,
      query.pageSize,
      total,
    );
  }

  @Post('/update')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async update(@Body() dto: UpdateMediaDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.mediaService.update(ownerId, dto);
    return this.results.message(data, 'media.updated');
  }

  @Delete('/:id')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async remove(@Param() params: MediaIdParamDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.mediaService.remove(ownerId, params.id);
    return this.results.message(data, 'media.deleted');
  }

  // Both decorators are required: `@Throttle` alone enforces nothing under the
  // global `ThrottlerSkipGuard`, which is inert in v6.
  @Post('/delete-many')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  async removeMany(@Body() dto: DeleteManyMediaDto, @User() user: payloadType) {
    const ownerId = user.ownerId || user.userId;
    const data = await this.mediaService.removeMany(ownerId, dto.ids);
    return this.results.message(data, 'media.deleted_many');
  }
}
