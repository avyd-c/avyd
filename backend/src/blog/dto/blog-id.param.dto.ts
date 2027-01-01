import { IsUUID } from 'class-validator';

/**
 * Admin route-param DTO. A malformed id is a 400 (validation pipe); a
 * well-formed but unknown id stays a 404 from the service.
 */
export class BlogIdParamDto {
  @IsUUID('all')
  id: string;
}
