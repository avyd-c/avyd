import { BarChart3, ChefHat, Tag, type LucideIcon } from "lucide-react";

/**
 * The «پیام‌های آماده» list: prompts the owner can send as they are, or reword
 * before sending. Plain strings on purpose — no icon, no description, no tone —
 * because a prompt is a sentence, not a feature.
 *
 * Every entry is one the assistant already answers or proposes (the same seeds
 * the old tool rail carried), so clicking one can never land on a different
 * answer than the words promise.
 */
export const QUICK_PROMPTS: string[] = [
  "گزارش فروش هفته گذشته را بده",
  "کدام اقلام انبار رو به اتمام هستند؟",
  "کدام آیتم‌های منو کم‌فروش هستند؟",
  "وضعیت مشتری‌های وفادار را تحلیل کن",
  "برای آخر هفته چه چیزی سفارش بدهم؟",
  "یک منوی جدید برای کافه بساز",
  "امروز چه چیزی نیاز به رسیدگی دارد؟",
  "ماندهٔ بدهی مشتری‌ها چقدر است؟",
  "رسپی را از کجا و چطور تعریف کنم؟",
];

/**
 * What the assistant does, as three one-liners. Read by the dashboard spotlight
 * on the home page, which is why it outlived the tools rail.
 */
export const ASSISTANT_CAPABILITIES: {
  title: string;
  description: string;
  icon: LucideIcon;
}[] = [
  {
    title: "گزارش می‌گیرد",
    description: "فروش، موجودی و مشتری‌ها را خودش تحلیل می‌کند.",
    icon: BarChart3,
  },
  {
    title: "تغییر می‌دهد",
    description: "قیمت و آیتم‌ها را با یک تأیید ساده به‌روز می‌کند.",
    icon: Tag,
  },
  {
    title: "توضیح می‌دهد",
    description: "به زبان ساده می‌گوید چه اتفاقی افتاده و چه کنیم.",
    icon: ChefHat,
  },
];