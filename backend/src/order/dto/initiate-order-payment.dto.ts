import { IsNotEmpty, IsUUID } from 'class-validator';

/**
 * Starts one online payment for an order (#311, slice 3 of #228).
 *
 * Deliberately carries no money: the charged `amount` is server-derived from
 * the order's remaining balance (`total` minus the tenders already registered),
 * read under the same order row lock `/order/tender` uses. The client can never
 * propose an amount: it is an undeclared field here and the strict pipe
 * (`whitelist + forbidNonWhitelisted`) rejects it with a 400.
 *
 * The answer is the gateway trackId and its Zibal start URL; the tender
 * itself is written only by the verified callback, never by this call.
 */
export class InitiateOrderPaymentDto {
  @IsNotEmpty()
  @IsUUID('all')
  orderId: string;
}
