import type { ReportSection } from "./types";

export interface ReportOverviewSectionInput {
  ordersAllowed: boolean;
  inventoryAllowed: boolean;
}

/**
 * The `include` list the reports page sends to `GET /reports/overview`.
 *
 * `shifts` is unconditional: the backend narrows that section to the caller for
 * an employee token (the same rule as `/shift/report`). Dropping it here for a
 * role would hide the employee's own shifts instead of protecting colleagues'
 * cash data, so the client keeps the wire identical for every role.
 */
export function reportOverviewSections({
  ordersAllowed,
  inventoryAllowed,
}: ReportOverviewSectionInput): ReportSection[] {
  // The page draws the range from `breakdowns.daily`, never `sales.trend`,
  // so `sales` is deliberately not requested here.
  const sections: ReportSection[] = ["shifts", "ratingsSummary"];
  if (ordersAllowed) sections.push("breakdowns");
  if (inventoryAllowed) sections.push("inventory");
  return sections;
}
