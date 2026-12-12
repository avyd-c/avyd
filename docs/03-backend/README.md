# 03 — بک‌اند

<div dir="rtl">

`backend/` — NestJS 11 روی Fastify، Prisma 7 + PostgreSQL 16، Redis. ورودی:
`src/main.ts` → `src/app.module.ts`. حدود ۱۲۱ فایل TypeScript و ۲۷ اسپک.

| سند | چه چیزی را پوشش می‌دهد |
| --- | --- |
| [`structure-and-patterns.md`](./structure-and-patterns.md) | ساختار پوشه، سه لایه، DTO، اسکیما، تست |
| [`data-model.md`](./data-model.md) | ۱۵ اسکیما، ایندکس‌ها، enumها، روابط |
| [`authentication.md`](./authentication.md) | ورود، OTP، توکن، کوکی، خروج، بازیابی |
| [`menu-and-content.md`](./menu-and-content.md) | منو/دسته/آیتم، slug، ترجمه، تم |
| [`ordering.md`](./ordering.md) | ماشین وضعیت سفارش + اتصال به انبار |
| [`inventory.md`](./inventory.md) | FIFO، واحدپایه، رسپه، تراکنش ممیزی |
| [`users-admin-subscription.md`](./users-admin-subscription.md) | کاربر، پنل ادمین، اشتراک |
| [`messaging-and-uploads.md`](./messaging-and-uploads.md) | پیامک/ایمیل، آپلود، i18n |

---

## پیش از نوشتن هر کد جدید

سه منبع را بخوانید — این‌ها مرجع قطعی‌اند، نه این مستندات:

1. [`../05-api/README.md`](../05-api/README.md) — قرارداد پوشش و مسیرها
2. [`../../.opencode/docs/CONVENTIONS-backend.md`](../../.opencode/docs/CONVENTIONS-backend.md) — قواعد تأییدشده
3. [`../../backend/src/order/`](../../backend/src/order/) — **مرجع پیاده‌سازی**:
   جدیدترین ماژول، کامل‌ترین لایه‌بندی، بهترین پوشش تست. سراغ
   `order.controller.ts` و `order.service.ts` بروید.

> این مستندات رفتار را **توصیف** می‌کنند؛ `CONVENTIONS-backend.md` می‌گوید
> **چه باید بنویسید**. در تعارض، کد برنده است.

---

## نمای سریع ماژول‌ها

| ماژول | مسیرها | وضعیت |
| --- | --- | --- |
| `auth/` | `/auth/*` | ✅ |
| `user/` | `/user/*` | ✅ |
| `menu/` | `/menu` `/category` `/item` | ✅ |
| `order/` | `/order` `/orders` | ✅ |
| `customer/` | `/customer` | ✅ |
| `inventory/` | `/inventory` `/recipe` | ✅ |
| `media/` | `/media` | ✅ |
| `assistant/` | `/assistant` | ✅ |
| `employee/` | `/employee` `/cash-register` `/shift` | ✅ |
| `push/` | `/push` | ✅ مرورگر |
| `admin/` | `/admin/*` (`role: admin`) | ✅ |
| `upload/` | توسط `@UploadForm` | ✅ |
| `messaging/` | بدون روت | ✅ بدون کنترلر |
| `subscription/` | `/subscription` | ✅ API کامل · ⚠️ اعمال محدودیت پلن |
| `common/` | — | ✅ |

</div>
