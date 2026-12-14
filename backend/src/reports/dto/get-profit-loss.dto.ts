import { IsDateString } from 'class-validator';

/**
 * Range input for `GET /reports/profit-loss` and its CSV export (#272).
 *
 * Both ends are REQUIRED: a statement without a period is not a statement,
 * and the service caps the span at `PROFIT_LOSS_MAX_RANGE_DAYS` (366).
 *
 * A value may be a bare `YYYY-MM-DD` (the whole LOCAL day, like the expense
 * ledger) or a full ISO instant; the service resolves it with the same local
 * day arithmetic. The DTO only guarantees shape: an inverted range or an
 * over-long span is rejected by the service with `reports.invalid_range` /
 * `reports.range_too_long`.
 */
export class GetProfitLossDto {
  @IsDateString({}, { message: 'reports.invalid_range' })
  from!: string;

  @IsDateString({}, { message: 'reports.invalid_range' })
  to!: string;
}
