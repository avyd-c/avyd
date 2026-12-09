import {
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  ADJUSTMENT_DIRECTIONS,
  PROPOSAL_KINDS,
  type AdjustmentDirection,
  type ProposalKind,
} from '../inventory.constants';

export class CreateProposalDto {
  @IsNotEmpty()
  @IsString()
  itemId: string;

  @IsNotEmpty()
  @IsString()
  @IsIn(PROPOSAL_KINDS as unknown as string[])
  kind: ProposalKind;

  @IsNotEmpty()
  @IsNumber()
  @Type(() => Number)
  qty: number;

  @IsNotEmpty()
  @IsString()
  unit: string;

  /** Purchase price per ONE `unit`. Required for STOCK_IN only. */
  @ValidateIf((o: CreateProposalDto) => o.kind === 'STOCK_IN')
  @IsNotEmpty()
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  unitPrice?: number;

  /** Sign of the delta. Required for ADJUSTMENT only. */
  @ValidateIf((o: CreateProposalDto) => o.kind === 'ADJUSTMENT')
  @IsNotEmpty()
  @IsString()
  @IsIn(ADJUSTMENT_DIRECTIONS as unknown as string[])
  adjustmentDirection?: AdjustmentDirection;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}
