import { ArticleActionDto } from './article-action.dto';

/**
 * Restore payload: copy an old revision into a new draft revision.
 * Same shape as the other revision actions.
 */
export class RestoreArticleDto extends ArticleActionDto {}
