import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  /** Liveness: unauthenticated, envelope-only, never touches shared state. */
  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  /**
   * Readiness: 200 with `{ status: 'ok', database: 'up', cache: 'up' }` in the
   * envelope's `data`, or 503 (same envelope) when either dependency is down.
   * The compose healthcheck and the deploy smoke both use this route.
   */
  @Get('health/ready')
  ready() {
    return this.appService.readiness();
  }
}
