import { IsUUID, IsNotEmpty } from 'class-validator';

export class ListRatingsDto {
  /** Menu item whose visible ratings are aggregated. No pagination — the full visible set folds into one aggregate. */
  @IsNotEmpty()
  @IsUUID('all')
  itemId: string;
}
