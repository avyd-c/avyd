import { IsString, MaxLength } from 'class-validator';

/**
 * Public slug/asset params. Deliberately NOT `@IsUUID`/`@Matches`: a
 * malformed value must answer 404 from the service (`blog.post_not_found`
 * / `blog.asset_not_found`), never a 400 that confirms the route shape.
 */
export class BlogSlugParamDto {
  @IsString()
  @MaxLength(100)
  slug: string;
}

export class BlogAssetParamDto {
  @IsString()
  @MaxLength(100)
  assetId: string;
}
