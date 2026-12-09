# کاربر، ادمین، اشتراک، کارمند، رسانه، دستیار، Push

<div dir="rtl">

## کاربر (`user/`)

- **پروفایل:** اطلاعات کسب‌وکار، لوگو، تنظیمات ظاهر/اعلان/زبان.
- **احراز هویت تلفن/ایمیل:** بررسی و تأیید.
- **امنیت:** تغییر/بازیابی رمز، session store (issue #94 بسته شده).
- مسیر: `/user/*` — `backend/src/user/`.

## پنل ادمین (`admin/`)

- فهرست/جستجو/ویرایش/حذف کاربران (`backend/src/admin/admin.controller.ts`).
- Audit log — issue #97 (باز).
- مسیر: `/admin/*` با `@Roles('admin')`.

## اشتراک (`subscription/`)

- **کاتالوگ:** سه پلن `free` / `plus` / `pro` با نام‌های «پلن رایگان»، «پلن پلاس» و
  «پلن پرو». منبع قیمت، ستون `price` در `subscription_plans` است (ماهانه، تومان).
  ردیف‌های `subscription_durations` را seeder می‌سازد، مبنای خرید نیستند و با ویرایش
  قیمت توسط ادمین بازنویسی نمی‌شوند؛ خرید، اعتبارسنجی تخفیف و تمدید مبلغ را با
  `durationPrice` از همان `price` حساب می‌کنند.
- **دوره‌ها و تخفیف:** ۱ ماهه، ۶ ماهه (۱۰٪ تخفیف) و ۱۲ ماهه (۲۰٪ تخفیف). محاسبه در
  `durationPrice` (`subscription.constants.ts`) است و همان تابع در seeder، خرید،
  اعتبارسنجی کد تخفیف و تمدید استفاده می‌شود. ۳ ماهه دیگر فروخته نمی‌شود؛ رکوردهای
  تاریخی ۳ ماهه فقط از مسیر `renew` با همان دوره تمدید می‌شوند.
- **مسیرها:** `GET /subscription/plans` (عمومی)، `GET /subscription/me` (پلن، مصرف و
  دوره/مبلغ آخرین اشتراک تکمیل‌شده یا لغوشدهٔ معتبر برای پلن فعلی)،
  `POST /subscription/purchase`،
  `POST /subscription/verify`، `POST /subscription/discount/validate`،
  `GET /subscription/history`، `POST /subscription/cancel`، `POST /subscription/renew`.
- **وضعیت:** API خرید/تأیید/تخفیف/تاریخچه/لغو/تمدید پیاده شده است. enforcement کامل
  محدودیت‌های پلن هنوز باقی است (issue #159).
- مسیر: `/subscription/*` — `backend/src/subscription/`.

## کارمند (`employee/`)

- تعریف کارمند، اختصاص صندوق، شیفت، ورود جداگانه.
- ماژول‌های: `employee.controller.ts`, `cash-register.controller.ts`, `shift.controller.ts`.
- مسیر: `/employee/*`, `/cash-register/*`, `/shift/*`.
- **اتصال سفارش به صندوق:** سفارش صندوقدار روی صندوق شیفت باز خودش ثبت می‌شود
  (`shift.no_open_shift` بدون شیفت باز). سفارش مدیر و سفارش عمومی QR به صندوقی
  نسبت داده می‌شود که «در حال کار» است: زودترین شیفت باز همان کسب‌وکار، و اگر هیچ
  شیفتی باز نباشد قدیمی‌ترین صندوق فعال؛ اگر کسب‌وکار هیچ صندوقی نداشته باشد
  سفارش بدون صندوق (سازگاری با داده‌های قدیمی) ثبت می‌شود. شناسهٔ صندوق هرگز از
  سمت مشتری/کلاینت QR خوانده نمی‌شود.
- **دسترسی کارمند:** فهرست/فید/جزئیات/توکن لغو سفارش و تغییر وضعیت فقط روی
  صندوق‌های منتسب به همان کارمند مجاز است؛ صندوق دیگر ۴۰۴ می‌دهد، نه ۴۰۳. تغییر
  وضعیت فقط روی صندوق شیفت باز کارمند انجام می‌شود.

## رسانه (`media/`)

- کتابخانهٔ رسانهٔ per-user (JSON + فایل). issue #73/#116/#117/#120.
- مسیر: `/media/*` — `backend/src/media/`.
- ذخیره‌سازی از `backend/src/storage/` می‌گذرد (`StorageService` با درایور
  `local` یا `s3`؛ MinIO در هر دو compose). سقف واقعی آپلود ۵MB و سهمیهٔ فضا
  از پلن (`storageBytes`) با fallback به `MEDIA_MAX_BYTES_PER_OWNER` است.
  مسیرهای جدید: `GET /media/stats`، `GET /media/:id`، `POST /media/update`.

## دستیار (`assistant/`)

- گفتگو با owner، اجرای ابزار (تغییرات در حساب)، گزارش/پیشنهاد.
- endpoint: `POST /assistant/message`, `POST /assistant/execute`.
- بهینه‌سازی با cache + vector DB — issue #157.
- مسیر: `/assistant/*` — `backend/src/assistant/`.

## Push (`push/`)

- ثبت اشتراک Web Push مرورگر (VAPID)، اعلان سفارش جدید.
- فقط مرورگر — اندروید پشتیبانی نمی‌شود (issue فاز ۴).
- مسیر: `/push/*` — `backend/src/push/`.

---

## به‌روزرسانی

- تغییر در هر ماژول → همین فایل + `data-model.md`

</div>
