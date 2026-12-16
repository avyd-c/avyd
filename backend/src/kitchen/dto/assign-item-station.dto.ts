import { IsNotEmpty, IsOptional, IsUUID } from 'class-validator';

/**
 * Routes one menu item to a station (#203).
 *
 * `stationId` omitted or `null` unroutes the item: an unrouted item stays on
 * the kitchen display for every station (it belongs to none), which is the
 * safe default for a menu the owner has not routed yet. One item carries one
 * station column, so a second assignment replaces the first.
 */
export class AssignItemStationDto {
  @IsNotEmpty()
  @IsUUID('all')
  itemId: string;

  @IsOptional()
  @IsUUID('all')
  stationId?: string | null;
}
