import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { CacheModule } from '@nestjs/cache-manager';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { buildCacheOptions } from './cache/cache-options';
import { UserModule } from './user/user.module';
import { SubscriptionModule } from './subscription/subscription.module';
import { ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerSkipGuard } from './common/guards/throttler-skip.guard';
import { UploadModule } from './upload/upload.module';
import { MessagingModule } from './messaging/messaging.module';
import {
  AcceptLanguageResolver,
  HeaderResolver,
  I18nModule,
  QueryResolver,
} from 'nestjs-i18n';
import * as path from 'path';
import { AdminModule } from './admin/admin.module';
import { menuModule } from './menu/menu.module';
import { CommonModule } from './common/Common.module';
import { InventoryModule } from './inventory/inventory.module';
import { OrderModule } from './order/order.module';
import { CustomerModule } from './customer/customer.module';
import { MediaModule } from './media/media.module';
import { AssistantModule } from './assistant/assistant.module';
import { EmployeeModule } from './employee/employee.module';
import { AuditModule } from './audit/audit.module';
import { ExpenseModule } from './expense/expense.module';
// #277: the dining-room map (floor sections + tables) and its occupancy reads.
import { TableModule } from './table/table.module';
import { ComplaintModule } from './complaint/complaint.module';
import { RatingsModule } from './ratings/ratings.module';
import { RecommendationsModule } from './recommendations/recommendations.module';
import { ReportsModule } from './reports/reports.module';
// #203: kitchen stations, the kitchen display queue and the ready move.
import { KitchenModule } from './kitchen/kitchen.module';
// #209: marketing campaigns over the existing messaging adapters.
import { CampaignModule } from './campaign/campaign.module';
import { BlogModule } from './blog/blog.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    CacheModule.registerAsync({
      isGlobal: true,
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) =>
        buildCacheOptions(configService),
      inject: [ConfigService],
    }),
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60000, limit: 5 }],
    }),
    I18nModule.forRoot({
      fallbackLanguage: 'fa',
      loaderOptions: {
        // Resolved from the compiled output: src/i18n in dev, dist/i18n in
        // prod (translations are copied there via nest-cli.json `assets`).
        path: path.join(__dirname, 'i18n'),
        watch: true,
      },
      resolvers: [
        { use: QueryResolver, options: ['lang'] },
        new HeaderResolver(['x-lang']),
        AcceptLanguageResolver,
      ],
    }),
    AuthModule,
    UserModule,
    SubscriptionModule,
    UploadModule,
    AdminModule,
    MessagingModule.register({
      defaultChannel: 'sms',
    }),
    menuModule,
    InventoryModule,
    OrderModule,
    // #194: tenant-scoped CRM foundation; the order flow resolves/creates
    // customers through its exported service.
    CustomerModule,
    MediaModule,
    CommonModule,
    // Reads orders, inventory and menus; registers POST /assistant/{message,execute}.
    AssistantModule,
    EmployeeModule,
    AuditModule,
    // #271: tenant expense ledger (`/expense` CRUD, audited writes).
    ExpenseModule,
    // #277: dining-room map (`/table` + `/table/floor-section`).
    TableModule,
    ComplaintModule,
    RatingsModule,
    RecommendationsModule,
    ReportsModule,
    // #203: `/station` CRUD + `/kitchen` display and ready move.
    KitchenModule,
    // #209: `/campaign` CRUD, preview, test send, schedule and dispatch.
    CampaignModule,
    BlogModule,
    PrismaModule,
  ],
  controllers: [AppController],
  providers: [AppService, { provide: APP_GUARD, useClass: ThrottlerSkipGuard }],
})
export class AppModule {}
