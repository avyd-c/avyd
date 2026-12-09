# فونت Vazirmatn

| مورد | مقدار |
| --- | --- |
| نام | Vazirmatn |
| نسخه | `v33.003` |
| منبع | https://github.com/rastikerdar/vazirmatn/releases/tag/v33.003 |
| مجوز | SIL Open Font License 1.1 — متن کامل: https://github.com/rastikerdar/vazirmatn/blob/master/OFL.txt |
| وزن‌های پیوست‌شده | `Regular` (400) · `Medium` (500) · `SemiBold` (600) · `Bold` (700) · `ExtraBold` (800) |

**چرا داخل مخزن است و نه CDN:** فرانت‌اند فونت را با `next/font/google`
در زمان build می‌گیرد (`frontend/AGENTS.md`)، اما اپ یک باینری است که روی
دستگاه نصب می‌شود و باید آفلاین هم درست رندر شود. فرانت‌اند فقط از
وزن‌های `medium / semibold / bold / extrabold` استفاده می‌کند و همین پنج وزن
اینجا هم آمده‌اند — وزن جدید اضافه نکنید مگر UI واقعاً بخواهد.

**نکته:** فایل‌های `Vazirmatn-UI-FD-*` (نسخهٔ «فارسی‌دیجیت») عمداً پیوست
**نشده‌اند**؛ تبدیل ارقام در `core/format/persian_format.dart` انجام می‌شود
تا متن قابل‌کپی و جستجو بماند (هم `libs/price.ts` در فرانت‌اند همین کار را
می‌کند).
