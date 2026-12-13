import { IsIn, IsOptional } from 'class-validator';

/**
 * Export formats the customer-data export can produce (#229).
 *
 * `json` is the complete structured export (customers, orders with their
 * items, debts) and the default; `csv` is the flat one-row-per-order
 * projection streamed as `text/csv`.
 */
export const CUSTOMER_EXPORT_FORMATS = ['json', 'csv'] as const;
export type CustomerExportFormat = (typeof CUSTOMER_EXPORT_FORMATS)[number];

/**
 * Query of `GET /customer/data/export`.
 *
 * `format` is the only knob: the tenant is taken from the verified token, so
 * one business can never export another's rows. There is deliberately no date
 * range or customer filter in this wave.
 */
export class ExportCustomerDataDto {
  @IsOptional()
  @IsIn(CUSTOMER_EXPORT_FORMATS as unknown as string[])
  format?: CustomerExportFormat;

  /**
   * The format the controller uses. Defaulting lives here, not at the call
   * site, the same way `PaginationQueryDto` owns its page defaults.
   */
  get formatOrDefault(): CustomerExportFormat {
    return this.format ?? 'json';
  }
}
