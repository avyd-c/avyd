import { redirect } from "next/navigation";

export default function LanguageSettingsPage() {
  redirect("/dashboard/settings/profile");

  return <div></div>;
}
