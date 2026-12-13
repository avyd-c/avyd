import { Controller, Get, Res } from '@nestjs/common';
import { FastifyReply } from 'fastify';
import { MetricsService } from '../observability/metrics.service';

/**
 * Prometheus scrape endpoint.
 *
 * Internal-only: unauthenticated like `GET /health/ready`, and the deployment
 * blocks `/api/health/metrics` at Nginx so it is never reachable from the
 * internet. It writes the registry body directly instead of going through
 * `ResponseInterceptor`, because the Prometheus exposition format is not the
 * JSON envelope; `@Res()` (no passthrough) is what tells Nest the handler
 * owns the response.
 */
@Controller('health')
export class MetricsController {
  constructor(private readonly metrics: MetricsService) {}

  @Get('metrics')
  async scrape(@Res() reply: FastifyReply): Promise<void> {
    const snapshot = await this.metrics.snapshot();
    reply.header('Content-Type', snapshot.contentType).send(snapshot.body);
  }
}
