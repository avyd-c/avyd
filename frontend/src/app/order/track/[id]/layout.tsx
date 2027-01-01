import { noindexMetadata } from "@/features/seo/policy";

export const metadata = noindexMetadata({ title: "پیگیری سفارش" });

export default function OrderTrackLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
