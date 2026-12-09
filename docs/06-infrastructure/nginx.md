# Nginx

<div dir="rtl">

## مسیریابی

- `/api/*` → backend:5000 (پیشوند `/api` حذف می‌شود via rewrite).
- `/*` → frontend:3000.

## نکات محوری

- بک‌اند هیچ پیشوند `/api` ندارد.
- `set $upstream_backend` باید **قبل از** `rewrite ... break` بیاید.
- Upstreamها در زمان درخواست resolve می‌شوند (`resolver 127.0.0.11`).
- TLS وجود ندارد (`listen 80` فقط) — issue #22/#25/#50.

## به‌روزرسانی

- مسیر جدید → `nginx/nginx.conf`

</div>
