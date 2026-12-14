import { Transform } from 'class-transformer';
import {
  IsUUID,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { CreatePublicOrderDto } from './create-public-order.dto';
import { ORDER_PAYMENT_METHODS } from '../order-status';

export class CreateManualOrderDto extends CreatePublicOrderDto {
  @IsOptional()
  @IsUUID('all')
  menuId?: string;

  @IsOptional()
  @IsString()
  slug?: string;

  /**
   * Owner flow: optional. When present it must be an active register owned
   * by the caller (else `cash_register.not_found`); when absent the order
   * is stored with no register link.
   * Cashier flow: accepted by the pipe but IGNORED — the register is
   * resolved server-side from the employee's open shift (#143).
   */
  @IsOptional()
  @IsUUID('all')
  cashRegisterId?: string;

  /**
   * Cashier flow: required on POST /order/create (else
   * `order.payment_required`); locked at creation for reporting (#141).
   * Owner flow: optional. When present it is stored on the order; `credit`
   * still requires `customerPhone` (else `order.credit_phone_required`).
   */
  @IsOptional()
  @IsIn([...ORDER_PAYMENT_METHODS])
  paymentMethod?: string;

  /**
   * Optional CRM link (#194). Must be a customer of the caller's own
   * business (else `customer.customer_not_found`, never 403). When absent,
   * a `customerPhone` resolves or creates the customer by phone instead.
   */
  @IsOptional()
  @IsUUID('all')
  customerId?: string;

  /**
   * Optional client-generated replay key (#290). A retried
   * `POST /order/create` with the same key returns the order the first call
   * created instead of a duplicate; the same key with a different payload is
   * a 409 (`order.create_idempotency_conflict`). Scoped to the business (the
   * owner id), so two businesses may use the same key independently. Absent
   * keeps today's behaviour: every call creates a new order. Trimmed; 1–100
   * characters.
   */
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  idempotencyKey?: string;
}
