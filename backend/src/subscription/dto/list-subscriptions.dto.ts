import { PaginationQueryDto } from 'src/common/dto/pagination.dto';

/**
 * Paging for `GET /admin/subscriptions`.
 *
 * No filters: page/limit come from {@link PaginationQueryDto}, so `?page=-1`,
 * `?page=abc` and `?limit=999999` are a 400 from the global pipe and never
 * reach the service as a negative skip or an unbounded scan.
 */
export class ListSubscriptionsQueryDto extends PaginationQueryDto {}
