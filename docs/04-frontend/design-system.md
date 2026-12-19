# سیستم طراحی (Design System) — DS v3

<div dir="rtl">

مرجع قطعی: [`../../frontend/AGENTS.md`](../../frontend/AGENTS.md) — این فایل فقط نمایه است و جزئیات را
تکرار نمی‌کند؛ تک‌منبع، `frontend/AGENTS.md` است. تصمیم هویت و قرارداد کامل در
[`ds-v3.md`](./ds-v3.md) قفل شده است. پالت جاری **DS v4 — اسپرسو/کرم/کارامِل** است
(سایدبار اسپرسو، سطح بژ، کارت کرم، دارک‌مود شب‌رُست).

## سطوح وب (خلاصه — جزئیات در §10 مرجع قطعی)

| سطح | مسیرها | قاعدهٔ کلیدی |
| --- | --- | --- |
| A — داشبورد مالک | `src/app/dashboard/*` | فارسی-only؛ بدون `PublicStringsProvider`؛ سطوح مات DS v3 |
| B — ادمین پلتفرم | `admin/` (مرجع: `admin/AGENTS.md`) | همان توکن‌ها؛ بدون فلوی مالک |
| C — سطوح مشتری | `src/app/menu/[slug]` (شش تم: `classic`/`midnight`/`garden`/`ocean`/`blossom`/`sunset`)، `CartBar.tsx`، `checkout`، `/orders`، `/order/track/[id]` | ترجمه از `usePublicStrings()` + هلپرهای `*For` + `languageDir()`؛ توکن‌های DS v2 به DS v3 مایگریت مکانیکی شدند و رندر یکپارچه شش‌تمی شد (re-art-direction لندینگ جداست) |
| D — وب موبایل | بدون کدبیس جدا (قواعد §5 مرجع قطعی) | سوییچ `md:`، بدون ۲ستونه زیر `sm`، `flex-wrap`، دراور با اوِرلی و بستن خودکار، لمس `w-9 h-9` به بالا، `h-dvh`، کف `300px` |

درخت کامل مسیرها در [`routing-and-structure.md`](./routing-and-structure.md) است.

## مرجع‌های بیرونی (الهام — بدون کد وندورشده)

Untitled UI (سایدبار/جدول/مودال/تنظیمات/لاگین)، داشبوردهای عملیاتی مات (Venu، BillQode Owner App،
KwickView — سلسله‌مراتب تصمیم و اسکن ۳۰ثانیه‌ای)، کیت‌های رایگان `shadcn/ui` (ساختار جدول/فرم/دیالوگ)،
DineDesk POS (فید سفارش/صندوق). نگاشت هرکدام در §10 مرجع قطعی است.

## کامپوننت‌ها

`Button`، `Card`، `Badge`، `Table`، `Modal`، `Input` (+ `libs/ds.ts` تک‌منبع تون‌ها، `libs/shell.ts` هلپرهای شل،
`libs/page-state.ts` در ادمین) — مشخصات در `frontend/AGENTS.md` و `admin/AGENTS.md`.

## به‌روزرسانی

- کامپوننت جدید → `frontend/AGENTS.md` (نه این فایل)
- DS v2 (Tangerine/Jet/Peach/Sage/Cream + شیشه) بازنشسته است؛ هیچ کد جدیدی نباید از آن استفاده کند

</div>
