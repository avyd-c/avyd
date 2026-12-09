import { redirect } from "next/navigation";

/**
 * `/dashboard/analytics` was folded into `/dashboard/reports` when the report
 * page took over the range-aware sales analysis. A server redirect keeps old
 * links working without mounting a second client page or store subscription.
 */
export default function AnalyticsPage() {
  return redirect("/dashboard/reports");
}
