import { Module } from '@nestjs/common';
import { ResponseInterceptor } from './interceptors/response.interceptor';
import { AllExceptionsFilter } from './filters/all-exceptions.filter';
import { ResponseFactory } from './response/response.factory';
import { MetricsController } from './health/metrics.controller';
import {
  ERROR_TRACKER,
  StructuredLogErrorTracker,
} from './observability/error-tracker';
import {
  MetricsService,
  sharedMetricsService,
} from './observability/metrics.service';

@Module({
  controllers: [MetricsController],
  providers: [
    ResponseInterceptor,
    AllExceptionsFilter,
    ResponseFactory,
    // The Fastify hooks are registered on the adapter before this module
    // exists, so the controller must read the same process-wide registry.
    { provide: MetricsService, useFactory: sharedMetricsService },
    { provide: ERROR_TRACKER, useClass: StructuredLogErrorTracker },
  ],
  exports: [ResponseFactory],
})
export class CommonModule {}
