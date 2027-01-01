import { Controller, Get, Param, Query, Res, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { FastifyReply } from 'fastify';
import { ResponseFactory } from 'src/common/response/response.factory';
import { BlogService } from '../services/blog.service';
import { BlogMediaService } from '../services/blog-media.service';
import { PageQueryDto } from '../dto/page-query.dto';
import { PublicSitemapQueryDto } from '../dto/public-sitemap-query.dto';
import {
  BlogAssetParamDto,
  BlogSlugParamDto,
} from '../dto/blog-slug-param.dto';

/**
 * Public blog reads — no auth guard (storefront/content routes), generous
 * throttle. `ThrottlerGuard` is what applies the limit; `@Throttle` alone
 * enforces nothing under the global ThrottlerSkipGuard. A draft or unknown
 * slug answers 404 from the service, never 403.
 */
@Controller('/blog/public')
export class BlogPublicController {
  constructor(
    private readonly blogService: BlogService,
    private readonly media: BlogMediaService,
    private readonly results: ResponseFactory,
  ) {}

  @Get('/articles')
  @Throttle({ default: { limit: 300, ttl: 60000 } })
  @UseGuards(ThrottlerGuard)
  async listArticles(@Query() query: PageQueryDto) {
    const result = await this.blogService.listPublicArticles(query.pageNumber);
    return this.results.paginated(
      result.items,
      result.page,
      result.pageSize,
      result.total,
    );
  }

  @Get('/articles/:slug')
  @Throttle({ default: { limit: 300, ttl: 60000 } })
  @UseGuards(ThrottlerGuard)
  async getArticle(@Param() params: BlogSlugParamDto) {
    return this.results.data(
      await this.blogService.getPublicArticle(params.slug),
    );
  }

  @Get('/categories')
  @Throttle({ default: { limit: 300, ttl: 60000 } })
  @UseGuards(ThrottlerGuard)
  async listCategories() {
    return this.results.data(await this.blogService.listPublicCategories());
  }

  @Get('/categories/:slug')
  @Throttle({ default: { limit: 300, ttl: 60000 } })
  @UseGuards(ThrottlerGuard)
  async getCategory(
    @Param() params: BlogSlugParamDto,
    @Query() query: PageQueryDto,
  ) {
    return this.results.data(
      await this.blogService.getPublicCategory(params.slug, query.pageNumber),
    );
  }

  @Get('/sitemap')
  @Throttle({ default: { limit: 300, ttl: 60000 } })
  @UseGuards(ThrottlerGuard)
  async getSitemap(@Query() query: PublicSitemapQueryDto) {
    const result = await this.blogService.getPublicSitemap(
      query.pageNumber,
      query.pageSizeValue,
    );
    return this.results.paginated(
      result.items,
      result.page,
      result.pageSize,
      result.total,
    );
  }

  // Bytes are written straight to the reply (the customer-data export
  // precedent): the global ResponseInterceptor can only carry JSON and
  // would envelope a returned Buffer. The trailing `results.data(null)`
  // keeps the interceptor's contract without a second send reaching the
  // client (Fastify ignores it, like the CSV export route).
  @Get('/media/:assetId')
  @Throttle({ default: { limit: 300, ttl: 60000 } })
  @UseGuards(ThrottlerGuard)
  async getMedia(
    @Param() params: BlogAssetParamDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const asset = await this.blogService.getPublicAsset(params.assetId);
    const bytes = await this.media.read(asset.objectKey);
    reply
      .header('Content-Type', 'image/webp')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'public, max-age=3600');
    reply.send(bytes);
    return this.results.data(null);
  }
}
