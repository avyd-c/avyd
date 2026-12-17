import { PaginationQueryDto } from '../../common/dto/pagination.dto';

/**
 * One page of a campaign's delivery log. The campaign id is a path parameter
 * (validated by `CampaignIdParamDto`), so the query only carries paging.
 */
export class ListCampaignDispatchesDto extends PaginationQueryDto {}
