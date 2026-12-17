import { IsUUID } from 'class-validator';

export class CampaignIdParamDto {
  @IsUUID('all')
  id: string;
}
