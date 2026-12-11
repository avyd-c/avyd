import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from '@nestjs/cache-manager';
import { randomUUID } from 'node:crypto';
import { PrismaService } from './prisma/prisma.service';

export interface ReadinessPayload {
  status: 'ok';
  database: 'up';
  cache: 'up';
}

@Injectable()
export class AppService {
  private readonly logger = new Logger(AppService.name);

  constructor(
    @Inject(CACHE_MANAGER) private cacheManger: Cache,
    private readonly prisma: PrismaService,
  ) {}

  getHello(): string {
    return 'Hello World!';
  }

  /**
   * Readiness, not liveness: `GET /` only proves the process answers. This
   * touches both dependencies the rest of the app cannot work without, so a
   * dead PostgreSQL or Redis turns the compose healthcheck and the deploy
   * smoke red instead of recording a broken stack as the last good commit.
   *
   * Both probes are bounded — a dependency that never answers is just as dead
   * as one that rejects — and the failure is a 503 through AllExceptionsFilter,
   * so the wire keeps the standard envelope. No new i18n key: the failure
   * reuses `common.operation_unsuccessful`.
   */
  async readiness(): Promise<ReadinessPayload> {
    try {
      await this.bounded(this.prisma.$queryRaw`SELECT 1`);
    } catch (error) {
      this.logger.error('readiness: PostgreSQL probe failed', String(error));
      throw new ServiceUnavailableException('common.operation_unsuccessful');
    }

    // A write + read-back + delete is a real round trip. A bare `get` could
    // succeed against a local fallback store while Redis is unreachable.
    const key = `health:ready:${randomUUID()}`;
    try {
      await this.bounded(this.cacheManger.set(key, 1, 1000));
      const seen = await this.bounded(this.cacheManger.get<number>(key));
      if (seen !== 1)
        throw new Error('cache round-trip did not read the value');
      await this.bounded(this.cacheManger.del(key));
    } catch (error) {
      this.logger.error('readiness: Redis probe failed', String(error));
      throw new ServiceUnavailableException('common.operation_unsuccessful');
    }

    return { status: 'ok', database: 'up', cache: 'up' };
  }

  private async bounded<T>(work: Promise<T>, ms = 2000): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        work,
        new Promise<T>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error('readiness probe timed out')),
            ms,
          );
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
}
