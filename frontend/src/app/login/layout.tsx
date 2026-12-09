import { Metadata } from "next";

export const metadata: Metadata = {
  title: "ورود - ثبت نام",
  description: "منوی دیجیتال آوید",
  alternates: { canonical: "/login" },
  openGraph: { url: "/login" },
};

export default function LoginLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
