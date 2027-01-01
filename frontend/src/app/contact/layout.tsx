import { indexableMetadata } from "@/features/seo/policy";

export const metadata = indexableMetadata({
  title: "تماس با آوید و راه‌های پشتیبانی",
  description:
    "راه‌های تماس با تیم آوید برای پرسش دربارهٔ تعرفه، راه‌اندازی و پشتیبانی؛ ایمیل و تلفن پشتیبانی فارسی.",
  path: "/contact",
});

export default function ContactLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
