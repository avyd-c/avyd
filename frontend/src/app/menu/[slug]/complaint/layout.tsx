import { noindexMetadata } from "@/features/seo/policy";

export const metadata = noindexMetadata({ title: "ثبت بازخورد" });

export default function MenuComplaintLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
