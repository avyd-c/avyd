import type { ReactNode } from "react";
import MainHeader from "@/components/MainHeader";
import MainFooter from "@/components/MainFooter";

/**
 * Public help shell: the marketing header/footer wrap every help page once,
 * so the home and the article pages stay pure server components whose content
 * is in the initial HTML (no API request, no client fetch).
 */
export default function HelpLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <MainHeader />
      {children}
      <MainFooter />
    </>
  );
}
