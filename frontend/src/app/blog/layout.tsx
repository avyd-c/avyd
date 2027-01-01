import type { ReactNode } from "react";
import MainHeader from "@/components/MainHeader";
import MainFooter from "@/components/MainFooter";

/**
 * Public blog shell: the marketing header/footer wrap every blog page once,
 * so the list, article and category pages stay pure server components whose
 * content is in the initial HTML (no client fetch).
 */
export default function BlogLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <MainHeader />
      {children}
      <MainFooter />
    </>
  );
}
