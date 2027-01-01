import { Module } from '@nestjs/common';
import { CommonModule } from '../common/Common.module';
import { AuditModule } from '../audit/audit.module';
import { BlogService } from './services/blog.service';
import { BlogRepository } from './services/blog.repository';
import { BlogMediaService } from './services/blog-media.service';
import { BlogPublicController } from './controllers/blog-public.controller';
import { BlogAdminController } from './controllers/blog-admin.controller';

/**
 * Blog platform: public storefront reads plus the admin editorial workflow
 * (draft revisions, review, publish, slug history, staged media).
 *
 * `PrismaModule` is global, so the repository injects `PrismaService`
 * directly; `AuditModule` is imported for the in-transaction audit trail.
 */
@Module({
  imports: [CommonModule, AuditModule],
  providers: [BlogService, BlogRepository, BlogMediaService],
  controllers: [BlogPublicController, BlogAdminController],
  exports: [BlogService],
})
export class BlogModule {}
