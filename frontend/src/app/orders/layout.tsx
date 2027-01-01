import { noindexMetadata } from "@/features/seo/policy";

export const metadata = noindexMetadata({ title: "سفارش‌ها" });

export default function OrdersLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
