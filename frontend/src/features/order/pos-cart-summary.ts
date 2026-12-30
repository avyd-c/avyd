/**
 * One shared answer for "how much is in the POS basket": the distinct line
 * count (قلم shown as rows), the total item quantity (what the basket badge
 * counts — two pizzas and a soda are three items on two lines), and the
 * money total. The floating basket, its badge and the cart panel all read
 * these three numbers, so they can never disagree.
 */
export interface PosCartSummary {
  /** Distinct cart lines with qty > 0. */
  lineCount: number;
  /** Total quantity across every line — the badge count. */
  itemCount: number;
  /** Sum of unit price × qty, in the price's own unit. */
  total: number;
}

export function summarizePosCart(
  lines: readonly { qty: number; unitPrice: number }[]
): PosCartSummary {
  let lineCount = 0;
  let itemCount = 0;
  let total = 0;
  for (const line of lines) {
    if (line.qty <= 0) continue;
    lineCount += 1;
    itemCount += line.qty;
    total += line.unitPrice * line.qty;
  }
  return { lineCount, itemCount, total };
}
