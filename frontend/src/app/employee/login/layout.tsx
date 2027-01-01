import { noindexMetadata } from "@/features/seo/policy";

export const metadata = noindexMetadata({
  title: "ورود کارمند",
  follow: true,
});

export default function EmployeeLoginLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
