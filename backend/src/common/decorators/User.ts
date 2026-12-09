import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { CustomFastifyRequest } from '../types/custom-request.interface';

export const User = createParamDecorator(
  (data: unknown, ctx: ExecutionContext) => {
    const request = ctx.switchToHttp().getRequest<CustomFastifyRequest>();
    return request.user;
  },
);
