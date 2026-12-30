import { redirect } from "next/navigation";

/**
 * The campaigns section is disabled in the dashboard UI. A server redirect
 * keeps old bookmarks working; the campaign store, features and backend stay.
 */
export default function CampaignsPage() {
  redirect("/dashboard");

  return <div></div>;
}
