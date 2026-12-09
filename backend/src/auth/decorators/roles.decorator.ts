import { SetMetadata } from '@nestjs/common';
import { payloadType } from '../interfaces/jwt-payload.interface';

export const Roles = (...roles: payloadType['role'][]) =>
  SetMetadata('roles', roles);
