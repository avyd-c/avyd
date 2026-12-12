import { IsUUID, IsNotEmpty } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';

export class ListRatingsDto extends PaginationQueryDto {
  /** Menu item whose visible ratings are aggregated. */
  @IsNotEmpty()
  @IsUUID('all')
  itemId: string;

  /**
   * The owner dashboard lists an item's reviews without paging parameters, so
   * an omitted `limit` means the full allowed page (100), not the shared 20;
   * the aggregate count still describes every row.
   */
  get pageSize(): number {
    return this.limit ?? 100;
  }
}
