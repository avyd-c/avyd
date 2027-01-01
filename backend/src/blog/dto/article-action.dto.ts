import { Type } from 'class-transformer';
import { IsInt, IsUUID, Min } from 'class-validator';

/** Shared optimistic-lock payload for revision actions. */
export class ArticleActionDto {
  @IsUUID('all')
  revisionId: string;

  @IsInt()
  @Min(1)
  @Type(() => Number)
  expectedVersion: number;
}
