import { IsBoolean, IsUUID, IsNotEmpty } from 'class-validator';

export class UpdateRatingDto {
  /** Target rating — updates carry their id, like UpdateMenuDto.id. */
  @IsNotEmpty()
  @IsUUID('all')
  id: string;

  /**
   * Owner moderation flag: false hides the rating from the public aggregate.
   * No `@IsNotEmpty()` here — `false` is a valid value and `IsNotEmpty`
   * would reject it.
   */
  @IsBoolean()
  visible: boolean;
}
