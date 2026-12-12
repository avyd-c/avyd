import { IsUUID, IsIn, IsOptional, IsString } from 'class-validator';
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
}
