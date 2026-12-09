# سفارش (Ordering)

<div dir="rtl">

## مسیرها

`/order`, `/orders` — `backend/src/order/`.

## ماشین وضعیت

سه نوع سفارش: `dine_in`, `takeaway`, `delivery`.
وضعیت‌ها با تغییر وضعیت پیش می‌روند (pending → preparing → ready → delivered/cancelled).

## سفارش عمومی (مشتری بدون حساب)

- `POST /order/public/:slug` — ثبت سفارش.
- `GET /order/public/track/:id` — پیگیری.
- `POST /order/public/cancel` — لغو با `cancelToken`.

## سفارش مدیریتی

- فهرست با فیلتر وضعیت/نوع/جستجو.
- تغییر وضعیت، خلاصهٔ آمار.
- فید زنده: `GET /orders/feed` (پولینگ ۳۰s).

## اسنپ‌شات

قیمت و نام در زمان ثبت سفارش ذخیره می‌شوند؛ ویرایش منو بعداً سفارش قدیمی را تغییر نمی‌دهد.

## اتصال به انبار

هنگام تأیید سفارش، رسپهٔ آیتم‌ها مصرف FIFO از انبار را trigger می‌کند.

## به‌روزرسانی

- وضعیت جدید → این سند + `order-status.ts`

</div>
