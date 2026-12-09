import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

/**
 * Global because every feature module is a persistence consumer. Importing it
 * once in `AppModule` is what lets a module inject `PrismaService` without
 * repeating the provider in eighteen `forFeature`-style blocks.
 */
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
