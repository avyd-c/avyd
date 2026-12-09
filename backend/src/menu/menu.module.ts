import { forwardRef, Module } from '@nestjs/common';
import { MenuService } from './services/menu.service';
import { MenuController } from './controller/menu.controller';
import { UploadModule } from 'src/upload/upload.module';
import { AuthModule } from 'src/auth/auth.module';
import { MenuRepository } from './services/menu.repository';
import { CategoryRepository } from './services/category.repository';
import { ItemRepository } from './services/item.repository';
import { CategoryController } from './controller/category.controller';
import { ItemController } from './controller/item.controller';
import { MyMemoryTranslationProvider } from './services/mymemory-translation.provider';
import { CommonModule } from 'src/common/Common.module';
import { SubscriptionModule } from 'src/subscription/subscription.module';
import { MediaModule } from 'src/media/media.module';
import { InventoryModule } from 'src/inventory/inventory.module';

@Module({
  imports: [
    UploadModule,
    CommonModule,
    // Supplies the exported `PlanLimitsService`, so a create is charged to the
    // owner's plan ceiling.
    SubscriptionModule,
    // Supplies the exported `MediaService`, so an image upload writes its
    // Media row beside the menu write. Plain import, same reason as above.
    MediaModule,
    // Supplies `RecipeService`, so an item create/update can persist its
    // recipe in the same request. Forwarded because InventoryModule imports
    // this module back for `ItemRepository`.
    forwardRef(() => InventoryModule),
    forwardRef(() => AuthModule),
  ],
  providers: [
    MenuService,
    MenuRepository,
    CategoryRepository,
    ItemRepository,
    // Injected into MenuService; nothing else in the app asks for it, so it is
    // not exported.
    MyMemoryTranslationProvider,
  ],
  controllers: [MenuController, CategoryController, ItemController],
  // `MenuService` is exported for the assistant, which writes menus through the
  // service rather than through the repositories: `createMenu` / `createCategory`
  // are what charge the plan ceiling, derive the slug and normalise languages.
  exports: [ItemRepository, MenuRepository, MenuService],
})
export class menuModule {}
