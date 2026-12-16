import { IsUUID } from 'class-validator';

/** `:id` segment of a station route: malformed is a 400, unknown a 404. */
export class StationIdParamDto {
  @IsUUID('all')
  id: string;
}
