import { IsUUID } from 'class-validator';

/**
 * Route-param DTO for `/admin/user/:id`. A malformed id is a 400
 * (`validation.isUuid`), while a well-formed but unknown id stays a 404
 * from the service.
 */
export class UserIdParamDto {
  @IsUUID('all')
  id: string;
}
