import type {
  AssistantReply,
  AssistantReport,
  ProposedActionDraft,
} from "./types";

/**
 * Frontend-only reply engine — disabled by default (W0-08).
 *
 * The real backend answers `POST /assistant/message`. This module exists only
 * for builds that opt into `NEXT_PUBLIC_ASSISTANT_DEMO=true`, where it returns
 * canned, deliberately fake answers shaped like the real response. It is
 * imported dynamically from the thunk on that branch only, so a default build
 * never ships these fabricated figures to the browser.
 */

type Reply = AssistantReply;

function mentions(prompt: string, ...words: string[]): boolean {
  return words.some((word) => prompt.includes(word));
}

const SALES_REPORT: AssistantReport = {
  title: "گزارش فروش",
  period: "هفته گذشته · ۳ تا ۹ آبان",
  metrics: [
    { label: "درآمد کل", value: "۴۸٬۲۰۰٬۰۰۰ تومان", delta: "+۱۲٪", tone: "up" },
    { label: "تعداد سفارش", value: "۳۱۲", delta: "+۸٪", tone: "up" },
    { label: "میانگین سبد", value: "۱۵۴٬۰۰۰ تومان", delta: "+۳٪", tone: "up" },
  ],
  rows: [
    { label: "لاتّه", value: "۹۸ سفارش", share: 100 },
    { label: "چای", value: "۷۴ سفارش", share: 76 },
    { label: "برگر مخصوص", value: "۵۱ سفارش", share: 52 },
    { label: "کیک توت‌فرنگی", value: "۲۲ سفارش", share: 22 },
  ],
  footer: "پیشنهاد: ساعت ۱۸ تا ۲۱ بیشترین فروش را دارد؛ بنر تخفیف همان بازه بگذارید.",
};

const STOCK_REPORT: AssistantReport = {
  title: "گزارش موجودی انبار",
  period: "امروز",
  metrics: [
    { label: "اقلام بحرانی", value: "۳", delta: "+۱", tone: "down" },
    { label: "اقلام رو به اتمام", value: "۵", delta: "بدون تغییر", tone: "flat" },
    { label: "ارزش موجودی", value: "۳۱٬۴۰۰٬۰۰۰ تومان", delta: "-۴٪", tone: "down" },
  ],
  // One unit per report — the bars compare value, not mixed quantities.
  rows: [
    { label: "دانه قهوه", value: "۹٬۲۵۰٬۰۰۰ تومان", share: 100 },
    { label: "شیر ۱ لیتری", value: "۴٬۸۰۰٬۰۰۰ تومان", share: 52 },
    { label: "آرد", value: "۲٬۱۰۰٬۰۰۰ تومان", share: 23 },
  ],
  footer: "پیشنهاد: سفارش مجدد شیر و دانه قهوه را همین امروز ثبت کنید.",
};

const CUSTOMER_REPORT: AssistantReport = {
  title: "تحلیل مشتری‌ها",
  period: "۳۰ روز گذشته",
  metrics: [
    { label: "مشتری یکتا", value: "۱٬۸۴۰", delta: "+۱۹٪", tone: "up" },
    { label: "بازگشتی", value: "۳۸٪", delta: "+۵٪", tone: "up" },
    { label: "وفادار", value: "۲۶۴", delta: "+۲۲", tone: "up" },
  ],
  rows: [
    { label: "مشهد", value: "۶۲۰ مشتری", share: 100 },
    { label: "تهران", value: "۵۱۰ مشتری", share: 82 },
    { label: "اصفهان", value: "۳۱۰ مشتری", share: 50 },
  ],
  footer: "پیشنهاد: برای ۲۶۴ مشتری وفادار یک کد تخفیف بفرستید.",
};

const LOW_SELLERS_REPORT: AssistantReport = {
  title: "آیتم‌های کم‌فروش",
  period: "۳۰ روز گذشته",
  metrics: [
    { label: "آیتم کم‌فروش", value: "۷", delta: "۳ مورد جدید", tone: "down" },
    { label: "فروش کل منو", value: "۱٬۸۲۰", delta: "+۶٪", tone: "up" },
  ],
  rows: [
    { label: "پنیر کبابی", value: "۱۷ فروش", share: 100 },
    { label: "آیس کافه", value: "۱۲ فروش", share: 71 },
    { label: "سیب زمینی سرخ‌کرده", value: "۹ فروش", share: 53 },
  ],
  footer: "پیشنهاد: سه مورد اول را از منوی برجسته خارج کنید یا قیمتشان را بازبینی کنید.",
};

const PRICE_REVIEW_REPORT: AssistantReport = {
  title: "بازبینی قیمت منو",
  period: "منوی فعال",
  metrics: [
    { label: "تعداد آیتم", value: "۲۶", delta: "بدون تغییر", tone: "flat" },
    { label: "میانگین قیمت", value: "۱۴۸٬۰۰۰ تومان", delta: "+۷٪", tone: "up" },
    { label: "گران‌ترین آیتم", value: "۳۹۰٬۰۰۰ تومان", delta: "استیک", tone: "flat" },
  ],
  rows: [
    { label: "غذای اصلی", value: "میانگین ۲۸۵٬۰۰۰ تومان", share: 100 },
    { label: "نوشیدنی‌ها", value: "میانگین ۱۲۰٬۰۰۰ تومان", share: 42 },
    { label: "دسر", value: "میانگین ۹۵٬۰۰۰ تومان", share: 33 },
  ],
  footer:
    "پیشنهاد: قیمت نوشیدنی‌ها نسبت به هزینه مواد اولیه پایین است؛ افزایش ۱۰٪ منطقی به نظر می‌رسد.",
};

/**
 * Persian keyboards type «۱۵» where the regex below expects «15», so fold the
 * two Arabic digit blocks down to Latin before reading a number out of a prompt.
 */
function toLatinDigits(raw: string): string {
  return raw
    .replace(/[۰-۹]/g, (char) => String(char.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (char) => String(char.charCodeAt(0) - 0x0660));
}

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/** Money and percentages both read in Persian digits, like the rest of the panel. */
function toPersianDigits(raw: string): string {
  return raw.replace(/\d/g, (digit) => PERSIAN_DIGITS[Number(digit)]);
}

/** Money as the rest of the panel writes it: Persian digits, «٬» groups. */
function formatToman(value: number): string {
  const grouped = String(Math.round(value)).replace(
    /\B(?=(\d{3})+(?!\d))/g,
    "٬"
  );
  return `${toPersianDigits(grouped)} تومان`;
}

/** Demo catalogue the price tool can reprice. */
const PRICEABLE_ITEMS = [
  { name: "آیس آمریکانو", price: 120000, match: /آیس/ },
  { name: "لاتّه", price: 150000, match: /لاتّه|لاته/ },
  { name: "موکا", price: 165000, match: /موکا/ },
  { name: "نوشابه قوطی", price: 45000, match: /نوشابه/ },
];

function priceAction(prompt: string): ProposedActionDraft {
  const digits = toLatinDigits(prompt);
  const match = digits.match(/(\d+)\s*(درصد|٪|%|percent)/);
  const raw = match ? Number(match[1]) : 10;
  const percent = Number.isFinite(raw) && raw > 0 ? Math.min(raw, 90) : 10;
  // «کم کن» may be typed with a plain space or a ZWNJ — accept both.
  const isDecrease = /(کاهش|تخفیف|ارزان|کم[\s‌]?کن|پایین)/.test(digits);

  // Naming one item reprices only that item; otherwise the whole drinks menu.
  const named = PRICEABLE_ITEMS.filter((item) => item.match.test(digits));
  const items = named.length > 0 ? named : PRICEABLE_ITEMS;
  const factor = isDecrease ? 1 - percent / 100 : 1 + percent / 100;
  const target = named.length === 1 ? named[0].name : "نوشیدنی‌ها";

  return {
    tool: "price_update",
    // A demo preview never executes (`args` is empty); the lowest risk makes
    // that explicit without inventing a confirmation phrase for it.
    risk: 1,
    title: `${isDecrease ? "کاهش" : "افزایش"} ${toPersianDigits(String(percent))}٪ قیمت ${target}`,
    description:
      named.length > 0
        ? "فقط آیتم‌هایی که نام بردی تغییر می‌کنند. قیمت قبلی و جدید هر کدام را می‌بینی."
        : "این تغییر روی همه آیتم‌های دسته نوشیدنی در منوی فعال اعمال می‌شود. قیمت قبلی هر آیتم را در جدول زیر می‌بینید.",
    changes: items.map((item) => ({
      label: item.name,
      from: formatToman(item.price),
      to: formatToman(item.price * factor),
    })),
  };
}

const menuItemAction = (prompt: string): ProposedActionDraft => {
  const named = /(?:به نام|آیتم|محصول)\s+«([^»]+)»/.exec(prompt);
  const title = named?.[1] ?? (/(?:به نام)\s+(.+)$/.exec(prompt)?.[1] ?? "").trim();

  return {
    tool: "menu_item",
    risk: 1,
    title: title ? `افزودن «${title}» به منو` : "افزودن آیتم جدید به منو",
    description:
      "آیتم در انتهای دسته نوشیدنی اضافه می‌شود و تا وقتی تأیید نکنید هیچ تغییری ذخیره نمی‌شود.",
    changes: [
      { label: "نام", to: title || "نام آیتم را بنویسید" },
      { label: "دسته", to: "نوشیدنی‌های گرم" },
      { label: "قیمت", to: "قیمت را بنویسید" },
      { label: "موجودی", to: "موجودی اولیه را بنویسید" },
    ],
  };
};

/** Deterministic keyword routing — no randomness, so the demo is reproducible. */
export function buildAssistantReply(prompt: string): Reply {
  const text = prompt.trim();

  if (mentions(text, "قیمت", "تخفیف", "گرون", "ارزان", "افزایش", "کاهش")) {
    // «بررسی/نظر/پیشنهاد قیمت» is a question, not an order — answer with a report.
    if (mentions(text, "بررسی", "نظر", "پیشنهاد", "ببین", "مناسب")) {
      return {
        text: "قیمت‌های منو را با هم مقایسه کردم؛ نوشیدنی‌ها نسبت به بقیه دسته‌ها ارزان‌تر هستند.",
        report: PRICE_REVIEW_REPORT,
      };
    }

    return {
      text: "حتماً. تغییر قیمت را آماده کردم؛ قبل از اجرا هر ردیف را بررسی کنید و بعد تأیید کنید.",
      action: priceAction(text),
    };
  }

  // Order matters: a question about the menu ("کم‌فروش", "موجودی") also contains
  // the word «آیتم», so the read-only branches have to win over the edit branch.
  if (mentions(text, "کم‌فروش", "کم فروش", "ضعیف", "برجسته")) {
    return {
      text: "آیتم‌های کم‌فروش را جدا کردم. بیشترین افت مربوط به میان‌پرده‌هاست، نه نوشیدنی‌ها.",
      report: LOW_SELLERS_REPORT,
    };
  }

  if (mentions(text, "موجودی", "انبار", "کمبود", "تموم", "اتمام")) {
    return {
      text: "وضعیت انبار را بررسی کردم؛ سه قلم به حد بحرانی رسیده‌اند و باید سفارش مجدد ثبت شود.",
      report: STOCK_REPORT,
    };
  }

  if (mentions(text, "منو", "آیتم", "غذا", "اضافه", "محصول")) {
    return {
      text: "آیتم جدید را برایت آماده کردم. اگر نام، قیمت و موجودی را کامل کنی، مستقیم به منو اضافه می‌شود.",
      action: menuItemAction(text),
    };
  }

  if (mentions(text, "مشتری", "وفادار", "بازگشتی")) {
    return {
      text: "رفتار مشتری‌ها را تحلیل کردم؛ نرخ بازگشت بالا رفته و مشهد بیشترین رشد را دارد.",
      report: CUSTOMER_REPORT,
    };
  }

  // «چه چیزی سفارش بدهم؟» is a purchase question, not a sales question — it has
  // to win over the فروش branch below, which also matches the word «سفارش».
  if (mentions(text, "بخرم", "خرید", "تهیه", "سفارش بده", "تأمین", "تامین")) {
    // A threshold reading is not a purchase quantity (§3.2): the demo must
    // not repeat the screenshot's leap from «رو به اتمام» to a weekend order.
    return {
      text: "طبق گزارش انبار، چند قلم به آستانهٔ بحرانی رسیده‌اند؛ اما این گزارش به‌تنهایی نمی‌گوید برای آخر هفته چه مقدار لازم دارید. می‌خواهی موجودی یک مادهٔ مشخص را بررسی کنیم؟",
      report: {
        ...STOCK_REPORT,
        footer:
          "این گزارش فقط اقلام نزدیک آستانه را نشان می‌دهد و مقدار خرید آخر هفته را مشخص نمی‌کند؛ برای مقدار دقیق، مصرف موردنیاز و زمان تأمین هم لازم است.",
      },
    };
  }

  if (mentions(text, "فروش", "درآمد", "گزارش", "هفته", "ماه")) {
    return {
      text: "گزارش را آماده کردم. فروش نسبت به هفته قبل بهتر شده و بیشترین رشد در ساعت‌های عصر دیده می‌شود.",
      report: SALES_REPORT,
    };
  }

  if (mentions(text, "سلام", "درود", "hello", "hi")) {
    return {
      text: "سلام! من دستیار هوشمند آوید هستم. می‌توانم گزارش فروش و موجودی بدهم یا قیمت‌ها و آیتم‌های منو را با یک تأیید ساده تغییر بدهم.",
    };
  }

  return {
    text: "متوجه شدم. می‌توانم فروش، موجودی انبار، قیمت‌ها و آیتم‌های منو را بررسی کنم. یکی از پیام‌های آماده را انتخاب کن یا دقیق‌تر بنویس تا شروع کنیم.",
  };
}

/**
 * Legacy demo greeting text (no fabricated report). The default conversation
 * uses `features/assistant/demo.ts` instead; this stays only for demo builds.
 */
export const ASSISTANT_GREETING: Pick<AssistantReply, "text"> = {
  text: "سلام! من دستیار هوشمند آوید هستم. کسب‌وکارت را می‌شناسم؛ بگو چه گزارشی می‌خواهی یا چه چیزی را باید تغییر بدهم.",
};