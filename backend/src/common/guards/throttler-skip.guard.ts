import {
  ThrottlerGuard,
  ThrottlerModuleOptions,
  ThrottlerStorage,
} from '@nestjs/throttler';
import { ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

@Injectable()
export class ThrottlerSkipGuard extends ThrottlerGuard {
  constructor(
    options: ThrottlerModuleOptions,
    storage: ThrottlerStorage,
    reflector: Reflector,
  ) {
    super(options, storage, reflector);
  }

  protected getTracker(req: Record<string, any>): Promise<string> {
    return Promise.resolve(req.ip);
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const throttlerMeta: [number, number] | undefined =
      this.reflector.getAllAndOverride('throttle', [
        context.getHandler(),
        context.getClass(),
      ]);

    if (!throttlerMeta) {
      return true;
    }

    return super.canActivate(context);
  }
}
