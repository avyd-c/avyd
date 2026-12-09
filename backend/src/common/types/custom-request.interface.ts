import { FastifyRequest } from 'fastify';
import { payloadType } from 'src/auth/interfaces/jwt-payload.interface';

export interface CustomFastifyRequest extends FastifyRequest {
  user: payloadType;
}
