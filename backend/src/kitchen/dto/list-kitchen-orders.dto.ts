import { IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';

/** One page of the kitchen queue (#203). */
export class ListKitchenOrdersDto extends PaginationQueryDto {
  /**
   * Only orders with at least one line routed to this station, and only that
   * station's lines in each order. Omitted shows the whole queue with every
   * line.
   */
  @IsOptional()
  @IsUUID('all')
  stationId?: string;
}
