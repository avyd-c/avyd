import { ArrayMaxSize, ArrayMinSize, IsArray, IsUUID } from 'class-validator';

/**
 * The complete accepted body is `{ ids: [...] }` — there is no other field.
 * The global ValidationPipe runs `forbidNonWhitelisted`, so any extra key is a
 * 400. 1..50 UUIDs per call; duplicate ids are deduplicated by the service, so
 * a repeated id is counted once and never deletes twice.
 */
export class DeleteManyMediaDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  ids!: string[];
}
