/**
 * Pure validation for the refund dialog (#198). Kept out of the component so
 * vitest can pin every branch without a DOM: the amount is a whole number in
 * the app's money unit (Toman, the same unit as `Order.total`), positive, and
 * never above the order's refundable balance (paid minus what the ledger
 * already refunded). The server enforces the same cap with
 * `order.refund_amount_invalid`; this helper only saves the round trip and
 * gives the field a Persian message the moment the number is wrong.
 */
export function refundAmountError(
  amount: string,
  refundable: number
): string | null {
  const raw = amount.trim();
  if (!raw) return "مبلغ بازپرداخت را وارد کنید.";

  const value = Number(raw);
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    return "مبلغ بازپرداخت باید عدد صحیح باشد.";
  }
  if (value <= 0) return "مبلغ بازپرداخت باید بیشتر از صفر باشد.";

  if (!Number.isFinite(refundable) || refundable <= 0) {
    return "این سفارش ماندهٔ قابل بازپرداخت ندارد.";
  }
  if (value > refundable) {
    return "مبلغ بازپرداخت از ماندهٔ قابل بازپرداخت بیشتر است.";
  }
  return null;
}
