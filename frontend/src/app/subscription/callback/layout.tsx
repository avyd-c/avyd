import { noindexMetadata } from "@/features/seo/policy";

export const metadata = noindexMetadata({ title: "نتیجه پرداخت" });

export default function SubscriptionCallbackLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
