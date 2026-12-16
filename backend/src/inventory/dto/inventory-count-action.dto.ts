import { IsUUID } from 'class-validator';

/** Target of a submit/approve/cancel action on one stock count (#204). */
export class InventoryCountIdDto {
  @IsUUID('all')
  countId: string;
}
