import { fetchPlansServer } from "@/features/subscription/plans-server";
import PricingClient from "./PricingClient";

/**
 * /pricing is server-rendered: the plan catalogue (names, prices, feature
 * rows) is fetched on the server so the initial HTML already carries the
 * content crawlers index — no client-side-only catalogue. Metadata stays in
 * `layout.tsx`; all interaction lives in `PricingClient`.
 */
export default async function PricingPage() {
  const initialPlans = await fetchPlansServer();
  return <PricingClient initialPlans={initialPlans} />;
}
