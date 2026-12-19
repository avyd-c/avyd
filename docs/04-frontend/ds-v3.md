# DS v3 — هویت بصری جدید آوید (فاز ۱: فونداسیون)

<div dir="rtl">

## ۱. چرا بازطراحی کامل؟

پنل فعلی (DS v2: Tangerine `#f29559` + Jet `#283845` + Peach/Sage/Cream + شیشه + orb تزئینی)
برای فاز MVP ساخته شده بود. سرچ ۲۰۲۶ (KwickView، Venu، BillQode، Material3 RTL،
راهنمای فارسی DEV) سه ایراد ساختاری نشان داد:

1. **نویز بصری برای اپراتور سرِ پا:** کارت شیشه‌ای + blur همه‌جا + orb رنگی،
   خوانایی ۳۰ثانیه‌ای (Daily Pulse: فروش، سفارش، labor/food cost، اکسپشن) را کند می‌کند.
2. **توکن‌های ازهم‌گسیخته:** `brand-/dashboard-/sage-/cream-` + `orange-/blue-` پراکنده در
   `admin/`، بدون `@theme` واحد. کنتراست متن تیره روی نارنجی (`text-dashboard-800` روی
   `bg-brand-500`) در نور سالن ضعیف است.
3. **RTL فیزیکی:** `left-3/right-3/ml/mr` به‌جای logical (`ms/me/ps/pe/start/end`)،
   بدهی فنی برای هر صفحه جدید.

DS v3 این سه را با **سطوح مات تمیز + بوردر ۱px + سایه ظریف** و **تک‌منبع `@theme`**
حل می‌کند. رفتار و API هیچ تغییری نمی‌کند (فاز ۱ فقط فونداسیون است).

## ۲. تصمیم هویت (lead — قضاوت، نه سلیقه)

> **به‌روزرسانی ۲۰۲۶-۱۲ — DS v4 «اسپرسو»:** پالت نارنجی/اسلیت با اسپرسو/کرم/کارامِل
> جایگزین شد تا داشبورد حس کافه‌ای بگیرد. نام‌های `ember-*`/`ink-*`/`sand-50`/
> `night-*` به‌عنوان alias حفظ شدند؛ کد جدید می‌تواند مستقیم از
> `espresso-*`/`cream-*`/`caramel-*`/`latte-*` استفاده کند.

| نقش | توکن | hex | کاربرد |
|---|---|---|---|
| Primary برند | `ember-500/600/700` (= `espresso-500/600/700`) | `#6f4a32/#5c3d29/#4a3020` | CTA، اکشن اصلی، فوکوس رینگ |
| پس‌زمینه Primary | `ember-50/100/200` | `#faf3e9/#f0e1ce/#e3cbb2` | سافت، هایلایت |
| سطح صفحه | `sand-50` | `#f6efe4` | بادی بژ روشن |
| سطح کارت | `cream-50/100/200` | `#fbf7f1/#f4ebdd/#eadcc8` | کارت، چیپ، هدر جدول |
| اعتماد/متن تیره | `ink-500/800/900` | `#2b1b13/#2b1b13/#1f140e` | هدر، متن جدی |
| اکسنت داده | `caramel-500/600` | `#b98045/#9a6634` | نمودار، هایلایت گرم |
| اکسنت دوم | `terracotta-500` | `#a85a3c` | سری دوم نمودار |
| سطح تیره | `night-800/900` | `#241811/#1a110c` | کارت/بادی دارک |
| خنثی | `stone-*` | مقیاس گرم (`500 #7a6350`) | متن/بوردر خنثی |
| خطر/هشدار/اطلاع | `red/amber/sky` | Tailwind | فقط در Badge و فیدبک |

- متن روی `ember-500` **سفید/کرم** است (**۷٫۷۷:۱** — AA کامل برای متن عادی)؛
  `hover:bg-ember-600` تیره‌تر می‌شود. متن اکسنت روی زمینهٔ بژ از
  `text-ember-700` (۱۰٫۶:۱) استفاده می‌کند و `text-ember-600` روی کارت کرم
  امن است؛ `text-ember-500` برای متن کوچک نیست.
- سایدبار در هر دو تم **قهوه‌ای اسپرسو** است: `bg-espresso-800 dark:bg-espresso-900`،
  متن کرم، پیل فعال کارامِلی. این تنها سطح تیرهٔ ثابت در حالت روشن است.
- فونت همان **Vazirmatn** می‌ماند (بدون وابستگی جدید).
- `Tangerine/Jet/Peach/Sage` و `orange-500/blue-800` پراکنده، منسوخ‌اند؛
  `cream-*` دیگر منسوخ نیست و سطح رسمی DS v4 است. `admin/` روی پالت قبلی می‌ماند.

## ۳. قرارداد فاز ۱ (verbatim — در هر دو بریف ایجنت‌ها همین بود)

- ساختار `@theme` در هر دو پنل (`frontend/src/app/globals.css` و `admin/src/index.css`) یکسان است؛
  پالت Espresso/Cream/Caramel/Latte فعلاً فقط در `frontend/` اعمال شده و
  `admin/` روی پالت قبلی مانده است.
- سطوح: لایت `bg-sand-50`، کارت `rounded-2xl bg-cream-50 dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-sm p-6`.
  بدون orb، بدون `backdrop-blur` روی کارت. بلور فقط روی اورلی مودال.
- شل موبایل: `MobileTabBar` ثابت پایین (`md:hidden`) + `main` با
  `pb-[calc(5rem+env(safe-area-inset-bottom))]`؛ هدر موبایل یک‌ردیفه و بدون همبرگر.
- Button: بیس `inline-flex items-center justify-center rounded-xl font-medium transition-all active:scale-[0.97] motion-reduce:active:scale-100 focus:outline-none focus:ring-2 focus:ring-ember-500/50 disabled:opacity-50 cursor-pointer`؛
  `default bg-ember-500 hover:bg-ember-600 text-white shadow-sm`؛
  `outline border border-stone-300 dark:border-white/10 bg-white dark:bg-night-800 text-stone-800 dark:text-stone-100 hover:border-ember-500`؛
  `destructive bg-red-600 hover:bg-red-700 text-white`؛ سایزهای `sm/md/lg` بدون تغییر.
- Badge (جدید): `inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium` + تون‌های `badgeToneClasses` در `libs/ds.ts`.
- Modal: اورلی `fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4`،
  باکس `w-full max-w-md rounded-2xl bg-white dark:bg-night-800 border border-stone-200 dark:border-white/10 shadow-xl p-6`،
  دکمه بستن `absolute end-3 top-3` (در RTL همان `left-3`، ولی logical و صحیح).
- RTL: فقط logical (`ms/me/ps/pe/start/end`)، `dir=rtl` یک‌بار در ریشه، اعداد/کد `dir=ltr`.
- دارک‌مود اجباری: هر یوتیلیتی رنگ، جفت `dark:` دارد. آیکون فقط `lucide-react`.
  موشن ≤۰.۲۵s + `motion-reduce:`.
- هلپر خالص `libs/ds.ts`: `DsTone` + `badgeToneClasses` + `dsToneFromStatus`
  (نگاشت فارسی/انگلیسی وضعیت‌ها، ناشناخته → `info`) + اسپک vitest کامل.

## ۴. فازبندی (size:L بود، پس خرد شد — همه انجام شد ✅)

- **فاز ۱:** توکن + Button/Card/Badge/Modal + `ds.ts` + همین سند ✅
- **فاز ۲:** شل هر دو پنل (Sidebar/Header/layout + AdminLayout/Sidebar/Header) + `shell.ts` ✅
- **فاز ۳:** صفحات همه‌به‌ترتیب ارزش اپراتور — سفارش، منوها، انبار/رسپی/مدیا، صندوق/شیفت/گزارش/آنالیز، تنظیمات، خانه، عملیاتی، منو/اسیستنت ✅
- **فاز ۴ (این بخش):** بازنویسی `frontend/AGENTS.md` و `admin/AGENTS.md` روی DS v3 + مایگریت مکانیکی سطوح مشتری/لندینگ + قفل نهایی ✅

## ۷. وضعیت پایانی و مرزهای آگاهانه

**انجام شد:** ساختار توکن هر دو پنل یکسان است (پالت رنگ فعلاً فقط در `frontend/` به‌روز
شده و `admin/` روی Ember/Ink است)؛
هیچ `brand-/dashboard-/sage-/cream-` در کدهای فعال نیست (حذف شد: `ORDER_STATUS_BADGE` بلااستفاده،
۳ هلپر بج مرده؛ بازنویسی: `AGENTS.md` هر دو پکیج، `design-system.md`).
قانون `aria-required` (نه `required` بومی) در هر دو پکیج قفل شد؛ `motion-a11y.spec` به stone منتقل شد.

**عمداً بیرون ماند (تصمیم محصول، نه بدهی فنی):**
- بازطراحی کامل لندینگ (ویترین مشتری اکنون یک رندر یکپارچه با شش تم، رنگ و سبک کارت است؛ re-art-direction لندینگ جدا می‌خواهد)
- اپ موبایل (`mobile/`) — بیرون scope پنل
- فونت Estedad (ارزیابی آینده؛ Vazirmatn ماند)
- `required` بومی در برابر `aria-required` — قانون `aria-required` قفل شد (§8.10)

**گیت‌ها در این محیط:** `node/npm` نصب نبود، پس `lint/test/build` در هیچ موجی اجرا نشد (همه `BLOCKED` اعلام شدند).
قبل از مرج، روی ماشینی با Node اجرا شود:
`cd frontend && npm run lint && npm run test && npm run build` و `cd admin && ...`
اسپک‌های جدید (`ds`, `shell`, `page-state`, `board`, `stock`, `summary`) و نگهبان‌های legacy
(`ds-v2.spec` اصلاح‌شده، `motion-a11y.spec` به‌روز) همه برای همین گیت نوشته شده‌اند.

## ۵. منابع الهام (بدون کد وندورشده)

- KwickView 8-layouts (Daily Pulse/Labor/Sales Mix)، AdminLTE restaurant 2026 (scope چندمستأجری RestoPOS).
- Venu (JetDesigns): تصمیم‌محوری نه completeness؛ BillQode Owner App: one-scroll pulse + insights-that-act.
- Material3 bidirectionality + Apple RTL + DEV Persian (Vazirmatn/Estedad، Jalali، ارقام فارسی، `dir=rtl` ریشه‌ای).

## ۶. به‌روزرسانی این سند

- تغییر توکن/کامپوننت فونداسیون → §۲ و §۳ همین فایل + `design-system.md`.
- تغییر شل/صفحه → سند فاز خودش، نه این فایل.

</div>
