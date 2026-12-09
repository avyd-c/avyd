import { IsNotEmpty, IsString } from 'class-validator';

export class DecideProposalDto {
  @IsNotEmpty()
  @IsString()
  proposalId: string;
}
