import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { FastifyReply } from 'fastify';
import type { MultipartFile } from '@fastify/multipart';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { Roles } from 'src/auth/decorators/roles.decorator';
import { User } from 'src/common/decorators/User';
import { CustomFastifyRequest } from 'src/common/types/custom-request.interface';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { ResponseFactory } from 'src/common/response/response.factory';
import { BlogService } from '../services/blog.service';
import { BlogMediaService } from '../services/blog-media.service';
import { AdminListArticlesDto } from '../dto/admin-list-articles.dto';
import { CreateArticleDto } from '../dto/create-article.dto';
import { UpdateArticleDto } from '../dto/update-article.dto';
import { ArticleActionDto } from '../dto/article-action.dto';
import { PublishArticleDto } from '../dto/publish-article.dto';
import { UnpublishArticleDto } from '../dto/unpublish-article.dto';
import { ChangeSlugDto } from '../dto/change-slug.dto';
import { RestoreArticleDto } from '../dto/restore-article.dto';
import { CreateCategoryDto } from '../dto/create-category.dto';
import { UpdateCategoryDto } from '../dto/update-category.dto';
import { ChangeCategorySlugDto } from '../dto/change-category-slug.dto';
import { CreateAuthorDto } from '../dto/create-author.dto';
import { UpdateAuthorDto } from '../dto/update-author.dto';
import { BlogIdParamDto } from '../dto/blog-id.param.dto';

/**
 * Platform-admin blog editorial routes. Every route is admin-guarded per
 * route (`@Roles('admin')` above the guards) and the actor's userId comes
 * from the verified token — the service owns publisher authority and all
 * editorial rules.
 */
@Controller('/admin/blog')
export class BlogAdminController {
  constructor(
    private readonly blogService: BlogService,
    private readonly media: BlogMediaService,
    private readonly results: ResponseFactory,
  ) {}

  @Get('/articles')
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async listArticles(@Query() query: AdminListArticlesDto) {
    const result = await this.blogService.getAdminList({
      page: query.pageNumber,
      pageSize: query.pageSizeValue,
      search: query.search,
      state: query.state,
    });
    return this.results.paginated(
      result.items,
      result.page,
      result.pageSize,
      result.total,
    );
  }

  @Get('/articles/:id')
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async getArticle(@Param() params: BlogIdParamDto) {
    return this.results.data(await this.blogService.getAdminDetail(params.id));
  }

  @Post('/articles/create')
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async createArticle(
    @Body() dto: CreateArticleDto,
    @User() user: payloadType,
  ) {
    const data = await this.blogService.createArticle(user.userId, dto);
    return this.results.message(data, 'blog.post_created');
  }

  @Post('/articles/:id/update')
  @HttpCode(HttpStatus.OK)
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async updateArticle(
    @Param() params: BlogIdParamDto,
    @Body() dto: UpdateArticleDto,
    @User() user: payloadType,
  ) {
    const data = await this.blogService.updateArticle(
      user.userId,
      params.id,
      dto,
    );
    return this.results.message(data, 'blog.post_updated');
  }

  @Post('/articles/:id/submit')
  @HttpCode(HttpStatus.OK)
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async submitArticle(
    @Param() params: BlogIdParamDto,
    @Body() dto: ArticleActionDto,
    @User() user: payloadType,
  ) {
    const data = await this.blogService.submit(user.userId, params.id, dto);
    return this.results.message(data, 'blog.post_submitted');
  }

  @Post('/articles/:id/approve')
  @HttpCode(HttpStatus.OK)
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async approveArticle(
    @Param() params: BlogIdParamDto,
    @Body() dto: ArticleActionDto,
    @User() user: payloadType,
  ) {
    const data = await this.blogService.approve(user.userId, params.id, dto);
    return this.results.message(data, 'blog.post_approved');
  }

  @Post('/articles/:id/publish')
  @HttpCode(HttpStatus.OK)
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async publishArticle(
    @Param() params: BlogIdParamDto,
    @Body() dto: PublishArticleDto,
    @User() user: payloadType,
  ) {
    const data = await this.blogService.publish(user.userId, params.id, dto);
    return this.results.message(data, 'blog.post_published');
  }

  @Post('/articles/:id/unpublish')
  @HttpCode(HttpStatus.OK)
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async unpublishArticle(
    @Param() params: BlogIdParamDto,
    @Body() dto: UnpublishArticleDto,
    @User() user: payloadType,
  ) {
    const data = await this.blogService.unpublish(user.userId, params.id, dto);
    return this.results.message(data, 'blog.post_unpublished');
  }

  @Post('/articles/:id/change-slug')
  @HttpCode(HttpStatus.OK)
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async changeSlug(
    @Param() params: BlogIdParamDto,
    @Body() dto: ChangeSlugDto,
    @User() user: payloadType,
  ) {
    const data = await this.blogService.changeSlug(user.userId, params.id, dto);
    return this.results.message(data, 'blog.slug_changed');
  }

  @Post('/articles/:id/restore')
  @HttpCode(HttpStatus.OK)
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async restoreArticle(
    @Param() params: BlogIdParamDto,
    @Body() dto: RestoreArticleDto,
    @User() user: payloadType,
  ) {
    const data = await this.blogService.restore(user.userId, params.id, dto);
    return this.results.message(data, 'blog.revision_restored');
  }

  // Multipart upload handled here (not @UploadForm): the blog re-encodes
  // to webp itself, so the first file part is read directly and handed to
  // the service, which owns the DB row and the file compensation.
  @Post('/assets/upload')
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  async uploadAsset(
    @Req() req: CustomFastifyRequest,
    @User() user: payloadType,
  ) {
    const multipartReq = req as CustomFastifyRequest & {
      file: () => Promise<MultipartFile | undefined>;
    };
    const part = await multipartReq.file();
    if (!part) {
      throw new BadRequestException('blog.asset_invalid_image');
    }
    const buffer = await part.toBuffer();
    const data = await this.blogService.createAsset(
      user.userId,
      buffer,
      part.mimetype,
    );
    return this.results.message(data, 'blog.asset_uploaded');
  }

  // Staged assets are admin-only previews: private caching and an explicit
  // noindex header keep them out of search indexes and shared caches.
  @Get('/assets/:id/preview')
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async previewAsset(
    @Param() params: BlogIdParamDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const asset = await this.blogService.getAssetForPreview(params.id);
    const bytes = await this.media.read(asset.objectKey);
    reply
      .header('Content-Type', asset.mime)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'private, no-store')
      .header('X-Robots-Tag', 'noindex');
    reply.send(bytes);
    return this.results.data(null);
  }

  @Get('/authors')
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async listAuthors() {
    return this.results.data(await this.blogService.listAuthors());
  }

  @Post('/authors/create')
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async createAuthor(@Body() dto: CreateAuthorDto, @User() user: payloadType) {
    const data = await this.blogService.createAuthor(user.userId, dto);
    return this.results.message(data, 'blog.author_created');
  }

  @Post('/authors/:id/update')
  @HttpCode(HttpStatus.OK)
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async updateAuthor(
    @Param() params: BlogIdParamDto,
    @Body() dto: UpdateAuthorDto,
    @User() user: payloadType,
  ) {
    const data = await this.blogService.updateAuthor(
      user.userId,
      params.id,
      dto,
    );
    return this.results.message(data, 'blog.author_updated');
  }

  @Get('/categories')
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 60 } })
  async listCategories() {
    return this.results.data(await this.blogService.listAdminCategories());
  }

  @Post('/categories/create')
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async createCategory(
    @Body() dto: CreateCategoryDto,
    @User() user: payloadType,
  ) {
    const data = await this.blogService.createCategory(user.userId, dto);
    return this.results.message(data, 'blog.category_created');
  }

  @Post('/categories/:id/update')
  @HttpCode(HttpStatus.OK)
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async updateCategory(
    @Param() params: BlogIdParamDto,
    @Body() dto: UpdateCategoryDto,
    @User() user: payloadType,
  ) {
    const data = await this.blogService.updateCategory(
      user.userId,
      params.id,
      dto,
    );
    return this.results.message(data, 'blog.category_updated');
  }

  @Post('/categories/:id/change-slug')
  @HttpCode(HttpStatus.OK)
  @Roles('admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async changeCategorySlug(
    @Param() params: BlogIdParamDto,
    @Body() dto: ChangeCategorySlugDto,
    @User() user: payloadType,
  ) {
    const data = await this.blogService.changeCategorySlug(
      user.userId,
      params.id,
      dto,
    );
    return this.results.message(data, 'blog.category_slug_changed');
  }
}
