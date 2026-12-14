import { Transform } from 'class-transformer';
import { IsString, MaxLength } from 'class-validator';

/**
 * Route-param DTO for `GET /complaint/public/:token`.
 *
 * Deliberately shape-lax: a token that is malformed, unknown or foreign is the
 * same 404 from the service (`complaint.complaint_not_found`), never a 400 that
 * would confirm a guess had the right format. The length bound is the only
 * rejection here; it keeps a pathological path segment out of the hash lookup.
 */
export class ComplaintLookupTokenParamDto {
  @IsString()
  @MaxLength(128)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  token: string;
}
