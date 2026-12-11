# Nginx

<div dir="rtl">

## مسیریابی

- `/api/*` → backend:5000 (پیشوند `/api` حذف می‌شود via rewrite).
- `/*` → frontend:3000.

## نکات محوری

- بک‌اند هیچ پیشوند `/api` ندارد.
- `set $upstream_backend` باید **قبل از** `rewrite ... break` بیاید.
- Upstreamها در زمان درخواست resolve می‌شوند (`resolver 127.0.0.11`).
- `nginx/nginx.conf` یک template است: هر دو استک آن را به
  `/etc/nginx/templates/default.conf.template` mount میکنند و image رسمی nginx
  هنگام راهاندازی با envsubst مینویسد. مقصد بکاند از `BACKEND_PORT` میآید
  (در prod برابر `PORT` است، پیشفرض 5000) — تغییر `PORT` مسیر `/api/*` را هم تغییر
  میدهد (issue #45). پورت dev ثابت 5000 است.
- TLS وجود ندارد (`listen 80` فقط) — issue #22/#25/#50.

## به‌روزرسانی

- مسیر جدید → `nginx/nginx.conf` (template؛ نسخه خام را مستقیم `nginx -t` نکنید،
  ابتدا `BACKEND_PORT` را envsubst کنید).

</div>
