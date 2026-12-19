# مستندات پروژهٔ آوید (avyd)

<div dir="rtl">

این پوشه، **مستندات رسمی و کامل پروژه** است. ساختار آن از شماره‌گذاری
سطح‌اول پیروی می‌کند تا ترتیب خواندن مشخص باشد: از «چیست» تا «چطور راه‌اندازی
می‌شود»، تا «چطور کار می‌کند»، تا «چطور مستقر می‌شود» و در نهایت «چطور
نگه‌داری می‌شود».

> **قاعدهٔ طلایی:** این مستندات از **کد** پیروی می‌کنند، نه برعکس. اگر نکته‌ای
> در اینجا با کد ناسازگار بود، **کد درست است** و این فایل باید اصلاح شود.
> هر ادعای فنی در این پوشه باید با مسیر فایل قابل پیگیری باشد.

---

## نقشهٔ مستندات

| # | پوشه | موضوع | برای چه کسی |
| --- | --- | --- | --- |
| 01 | [`01-overview/`](./01-overview/) | نمای کلی: محصول، معماری، پشتهٔ فناوری | هرکسی که برای اولین بار وارد می‌شود |
| 02 | [`02-setup/`](./02-setup/) | راه‌اندازی محلی، متغیرهای محیطی، عیب‌یابی | توسعه‌دهندهٔ تازه |
| 03 | [`03-backend/`](./03-backend/) | مدل داده و هر ماژول NestJS به‌تفکیک | توسعه‌دهندهٔ بک‌اند |
| 04 | [`04-frontend/`](./04-frontend/) | مسیرها، state، فرم‌ها، سیستم طراحی | توسعه‌دهندهٔ فرانت‌اند |
| 05 | [`05-api/`](./05-api/) | قرارداد HTTP: پوشش، endpointها، خطاها | هر دو سمت + مصرف‌کنندهٔ API |
| 06 | [`06-infrastructure/`](./06-infrastructure/) | Docker، Nginx، استقرار، CI/کیفیت | عملیات و DevOps |
| 07 | [`07-workflow/`](./07-workflow/) | قواعد توسعه، گردش issue، تیم عامل‌ها | هر مشارکت‌کننده‌ای |
| 08 | [`08-reference/`](./08-reference/) | واژه‌نامه، محدودیت‌های شناخته‌شده | مرجع سریع |
| 09 | [`09-mobile/`](./09-mobile/) | اپ اندروید آوید (Flutter): چرایی، پشته، معماری، راه‌اندازی | توسعه‌دهندهٔ موبایل + تصمیم‌گیرنده |
| 10 | [`10-assistant/`](./10-assistant/) | دستیار آوید: تصمیم‌های بسته‌شده، قرارداد مقصد، تسک‌ها و معیار پذیرش | توسعه‌دهنده/تیم اجرا |

---

## نقشهٔ سریع ماژول‌ها (بک‌اند)

`auth, user, menu, order, inventory, media, assistant, employee, push, admin,
upload, messaging, subscription, audit, complaint, ratings, recommendations,
reports, campaign, customer, expense, kitchen, table, common` — ۲۴ پوشهٔ ماژول
(۲۳ دامنه + `common`). `PushModule` از
`backend/src/order/order.module.ts` وارد می‌شود.

## نقشهٔ سریع صفحات (فرانت‌اند)

۶۴ صفحهٔ `page.tsx` در `frontend/src/app/` — شامل داشبورد (منو، سفارش، انبار،
رسپه، صندوق، شیفت، کارکنان، تحلیل، دستیار، رسانه، تنظیمات)، منوی عمومی،
پیگیری سفارش، و صفحات بازاریابی. پنل ادمین ۹ صفحهٔ مستقل در `admin/src/pages/` دارد.

---

## قواعد نگارش این مستندات

1. **زبان:** فارسی، راست‌به‌چپ. نام فایل‌ها، مسیرها، فرمان‌ها و اصطلاحات
   فنی به **انگلیسی** و در `backtick` می‌مانند.
2. **ارجاع مسیر:** هر ادعای فنی یک مسیر قابل پیگیری دارد.
3. **بدون حدس:** اگر چیزی را از کد استخراج نکرده‌اید، ننویسید.
4. **قدرت‌های گذشته ممنوع:** وضعیت فعلی را بررسی کنید.
5. **جدول به‌جای فهرست بلند.**
6. **پیوند متقابل.**
7. **نمونهٔ کد:** حداکثر ۱۰ خط.

---

## مراجع اصلی خارج از این پوشه

| فایل | چه چیزی را پوشش می‌دهد |
| --- | --- |
| [`../AGENTS.md`](../AGENTS.md) | قواعد کلی پروژه |
| [`../frontend/AGENTS.md`](../frontend/AGENTS.md) | سیستم طراحی UI |
| [`../admin/AGENTS.md`](../admin/AGENTS.md) | قواعد پنل ادمین |
| [`../mobile/AGENTS.md`](../mobile/AGENTS.md) | قواعد توسعهٔ اپ Flutter |
| [`../README.md`](../README.md) | معرفی سریع ریشهٔ مخزن |
| [`../.opencode/docs/PLAYBOOK.md`](../.opencode/docs/PLAYBOOK.md) | قواعد واگذاری کار |
| [`../.opencode/docs/CONVENTIONS-backend.md`](../.opencode/docs/CONVENTIONS-backend.md) | قواعد بک‌اند |
| [`../.opencode/docs/CONVENTIONS-frontend.md`](../.opencode/docs/CONVENTIONS-frontend.md) | قواعد فرانت‌اند |
| [`../.opencode/skills/change-workflow/SKILL.md`](../.opencode/skills/change-workflow/SKILL.md) | چرخهٔ اجباری هر درخواست |
| [`../.opencode/skills/deploy/SKILL.md`](../.opencode/skills/deploy/SKILL.md) | روش استقرار |
| [`../.opencode/skills/issue-workflow/SKILL.md`](../.opencode/skills/issue-workflow/SKILL.md) | چرخهٔ issue تا merge |

---

پروژه: **آوید** — سامانهٔ SaaS منوی دیجیتال برای کافه‌ها و رستوران‌ها 
مخزن: [`avyd-c/avyd`](https://github.com/avyd-c/avyd) — روی GitHub

</div>
