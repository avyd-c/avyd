import type { Metadata } from "next";

// No `openGraph` here on purpose: defining it would replace the root
// layout's OG block wholesale (Next.js does not merge openGraph), dropping
// type/siteName/locale/images. The root OG already carries url "/" — this
// layout only owns the canonical and the explicit index directive.
export const metadata: Metadata = {
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
};

export default function HomeLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
