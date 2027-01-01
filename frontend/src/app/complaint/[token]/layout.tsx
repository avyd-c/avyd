import { noindexMetadata } from "@/features/seo/policy";

export const metadata = noindexMetadata({ title: "پیگیری شکایت" });

export default function ComplaintLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
