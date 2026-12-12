import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

/**
 * Shared paging input.
 *
 * Both query strings and multipart fields arrive as strings, hence the
 * `@Type`. Every list DTO extends this instead of redeclaring the pair — the
 * previous split (some DTOs bounded, some not) meant `?page=abc` reached the
 * service as `NaN` on some routes and 400'd on others.
 *
 * The bounds live in the DTO, not the controller: `?days=9999` used to be
 * clamped inside `InventoryController.getExpiring` with `Math.min`, which put a
 * business limit in the transport layer.
 */
export abstract class PaginationQueryDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  @Type(() => Number)
  page?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  limit?: number;

  /** Defaults a controller would otherwise repeat at every call site. */
  get pageNumber(): number {
    return this.page ?? 1;
  }

  get pageSize(): number {
    return this.limit ?? 20;
  }
}
