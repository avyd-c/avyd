import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { MenuService } from '../services/menu.service';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RolesGuard } from 'src/auth/guards/roles.guard';
import { Roles } from 'src/auth/decorators/roles.decorator';
import {
  CreateMenuDto,
  TranslateMenuDto,
  TranslateMenuTextDto,
  UpdateMenuDto,
} from '../dto';
import { User } from 'src/common/decorators/User';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';
import { UploadForm } from 'src/upload/decorators/upload-form.decorator';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ResponseFactory } from 'src/common/response/response.factory';
import { ListMenusQueryDto } from '../dto/list-menu.dto';
import { MenuIdParamDto } from '../dto/id-param.dto';

@Controller('/menu')
export class MenuController {
  constructor(
    private readonly menuService: MenuService,
    private readonly results: ResponseFactory,
  ) {}

  // Public storefront route — no auth guard so customers can open /menu/:slug
  // without signing in. Generous throttle (60/min) since it serves end users.
  // The global ThrottlerSkipGuard is inert, so @Throttle needs this guard too.
  // `?lang=` selects a content language (falls back to the menu default).
  @Get('/public/:slug')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  async getPublicMenu(
    @Param('slug') slug: string,
    @Query('lang') lang?: string,
    @Res({ passthrough: true }) reply?: FastifyReply,
  ) {
    // The service caches the tree for a minute (#252); the header lets a
    // browser/CDN reuse the same envelope for the same window. The payload
    // depends on the resolved content language, so say so.
    reply?.header(
      'Cache-Control',
      'public, max-age=60, stale-while-revalidate=300',
    );
    reply?.header('Vary', 'Accept-Language, x-lang');
    return this.results.data(
      await this.menuService.getPublicMenuBySlug(slug, lang),
    );
  }

  @Get('/')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async getUserMenus(
    @Query() query: ListMenusQueryDto,
    @User() user: payloadType,
  ) {
    // Employees read their employer's menus (POS catalog, #144): owners are
    // unaffected (`ownerId` is absent on their token). Same convention as the
    // employee/shift/register controllers.
    const ownerId = user.ownerId || user.userId;
    const { items, total } = await this.menuService.getMenusByUserId(
      ownerId,
      query,
    );
    return this.results.paginated(
      items,
      query.pageNumber,
      query.pageSize,
      total,
    );
  }

  @Get('/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async getMenuById(
    @Param() params: MenuIdParamDto,
    @User() user: payloadType,
  ) {
    // Owner resolution like `getUserMenus` above: the service's ownership
    // check then runs against the employer, not the employee (#144).
    const ownerId = user.ownerId || user.userId;
    return this.results.data(
      await this.menuService.getMenuById(ownerId, params.id),
    );
  }

  @Post('/create')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  @UploadForm('./uploads/menus')
  async createMenu(
    @Body() dto: CreateMenuDto,
    @User() { userId }: payloadType,
  ) {
    const data = await this.menuService.createMenu(userId, dto);
    return this.results.message(data, 'menu.menu_created');
  }

  @Post('/update')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  @UploadForm('./uploads/menus')
  async updateMenu(
    @Body() dto: UpdateMenuDto,
    @User() { userId }: payloadType,
  ) {
    const data = await this.menuService.updateMenu(userId, dto);
    return this.results.message(data, 'menu.menu_updated');
  }

  @Delete('/:id')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 30 } })
  async deleteMenu(
    @Param() params: MenuIdParamDto,
    @User() { userId }: payloadType,
  ) {
    await this.menuService.deleteMenuWithRelations(params.id, userId);
    return this.results.messageOnly('menu.menu_deleted');
  }

  // Auth-adjacent and quota-metered: the vendor behind it is a shared free
  // endpoint, so the route is capped at 20/min — a burst from one client would
  // spend the restaurant's daily quota in seconds. Both decorators are
  // required: `@Throttle` metadata alone enforces nothing without
  // `ThrottlerGuard` on the route.
  @Post('/translate')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  async translateMenuText(@Body() dto: TranslateMenuTextDto) {
    const data = await this.menuService.translateMenuText(dto);
    return this.results.message(data, 'menu.translated');
  }

  // The whole-menu pass spends up to `MAX_TRANSLATIONS_PER_PASS` calls on the
  // same shared free vendor as `/translate` above, so it is metered harder:
  // 4/min keeps one owner from spending the deployment's daily quota in a
  // burst of clicks, and a pass that hits `remaining` simply resumes on the
  // next one. Both decorators are required — `@Throttle` metadata alone
  // enforces nothing without `ThrottlerGuard` on the route.
  @Post('/translate-menu')
  @Roles('user', 'admin')
  @UseGuards(JwtAuthGuard, RolesGuard, ThrottlerGuard)
  @Throttle({ default: { ttl: 60000, limit: 4 } })
  async translateMenu(
    @Body() dto: TranslateMenuDto,
    @User() { userId }: payloadType,
  ) {
    const data = await this.menuService.translateMenu(userId, dto);
    return this.results.message(data, 'menu.menu_translated');
  }
}
