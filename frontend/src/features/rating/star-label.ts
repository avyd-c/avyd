/**
 * Accessible name for a star rating (home-page testimonials, ratings page).
 *
 * The stars themselves are decorative icons; the value is announced once by
 * this label on a `role="img"` wrapper. Persian digits come from the one number
 * formatter (`formatNumber`) so the label matches every other read-only number.
 */
import { formatNumber } from "@/libs/price";

/** The five-star scale the UI renders. */
export const MAX_STARS = 5;

/** e.g. `starRatingLabel(5)` -> «امتیاز ۵ از ۵». */
export function starRatingLabel(rating: number, max: number = MAX_STARS): string {
  return `امتیاز ${formatNumber(rating)} از ${formatNumber(max)}`;
}
