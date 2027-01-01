import { indexableMetadata } from "@/features/seo/policy";

export const metadata = indexableMetadata({
  title: "قیمت و پلن‌های منوی دیجیتال",
  description:
    "پلن رایگان، پلاس و پروی آوید برای رستوران و کافه؛ مقایسهٔ امکانات و قیمت ماهانه، ۶ماهه و سالانه، بدون هزینهٔ پنهان و بدون تمدید خودکار.",
  path: "/pricing",
});

export default function PricingLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return children;
}
