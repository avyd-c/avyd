import { indexableMetadata } from "@/features/seo/policy";

export const metadata = indexableMetadata({
  title: "قوانین و شرایط استفاده",
  description:
    "قوانین و شرایط استفاده از خدمات آوید؛ حساب کاربری، پرداخت و اشتراک و سیاست حفظ حریم خصوصی.",
  path: "/terms",
});

export default function TermsLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
