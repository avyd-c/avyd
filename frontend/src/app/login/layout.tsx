import { noindexMetadata } from "@/features/seo/policy";

export const metadata = noindexMetadata({
  title: "ورود و ثبت‌نام",
  description:
    "ورود به حساب آوید با شماره موبایل و کد تأیید، یا ثبت‌نام و ساخت اولین منوی دیجیتال.",
  follow: true,
});

export default function LoginLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
