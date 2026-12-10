import { Transform } from 'class-transformer';
import { IsArray, IsDateString, IsIn, IsOptional } from 'class-validator';

/**
 * Sections `GET /reports/overview` can build, in stable wire spelling.
 *
 * No TypeScript `enum`: a const array + derived union, shared by the DTO
 * (`@IsIn`) and the service's section table. `ratings` is the per-item
 * aggregate kept for compatibility: still a valid token, but opt-in and never
 * in the default set. `ratingsSummary`, `breakdowns` and the `range` block are
 * the owner-dashboard redesign's additions.
 */
export const REPORT_SECTIONS = [
  'sales',
  'inventory',
  'shifts',
  'ratings',
  'breakdowns',
  'ratingsSummary',
] as const;

export type ReportSection = (typeof REPORT_SECTIONS)[number];

/**
 * Sections built when `include` is absent: every section except the legacy
 * per-item `ratings` aggregate. Derived from `REPORT_SECTIONS` so the default
 * cannot drift from the accepted spellings; `ratings` stays valid and is built
 * only when the caller asks for it explicitly.
 */
export const DEFAULT_REPORT_SECTIONS: readonly Exclude<
  ReportSection,
  'ratings'
>[] = REPORT_SECTIONS.filter(
  (section): section is Exclude<ReportSection, 'ratings'> =>
    section !== 'ratings',
);

/**
 * Range and section input for the aggregated reports overview
 * (`GET /reports/overview`).
 *
 * `from`/`to` are optional ISO 8601 date strings. Absent = unbounded on that
 * side. `from > to` is rejected by the service with `reports.invalid_range` —
 * the DTO only guarantees shape, never order.
 */
export class GetReportsOverviewDto {
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  /**
   * Sections to build, comma-separated on the query string
   * (`?include=sales,breakdowns`) or repeated (`?include=sales&include=shifts`).
   *
   * Absent = every section EXCEPT the legacy per-item `ratings` aggregate:
   * `sales`, `inventory`, `shifts`, `breakdowns`, `ratingsSummary` (see
   * `DEFAULT_REPORT_SECTIONS`). `ratings` remains a valid token and is built
   * only when explicitly requested (`?include=ratings`); `ratingsSummary`
   * stays in the default. An empty value (`?include=`) normalises to `[]` — an
   * explicit empty selection, not "all" — and duplicates are harmless.
   * Spellers must match `REPORT_SECTIONS` exactly; `ratingsSummary` is
   * camelCase, and an unknown or differently-cased token is a 400.
   */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean)
      : value,
  )
  @IsOptional()
  @IsArray()
  @IsIn(REPORT_SECTIONS as unknown as string[], { each: true })
  include?: ReportSection[];
}
