import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { Transform } from 'class-transformer';
import { PaginationQueryDto } from 'src/common/dto/pagination.dto';

export const LIST_USER_ROLES = ['admin', 'user', 'all'] as const;
export type ListUserRole = (typeof LIST_USER_ROLES)[number];

export class ListUsersQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  search?: string;

  @IsOptional()
  @IsString()
  @IsIn(LIST_USER_ROLES as unknown as string[])
  role?: ListUserRole;

  /** Defaults the admin form relies on when it omits a filter. */
  get searchOrDefault(): string {
    return this.search ?? '';
  }

  get roleOrDefault(): ListUserRole {
    return this.role ?? 'all';
  }
}
