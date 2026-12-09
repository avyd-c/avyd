# 06 — زیرساخت

<div dir="rtl">

| سند | چه چیزی را پوشش می‌دهد |
| --- | --- |
| [`docker.md`](./docker.md) | دو استک production و development |
| [`nginx.md`](./nginx.md) | مسیریابی، rewrite پیشوند /api |
| [`deployment.md`](./deployment.md) | runbook، deploy.sh، rollback.sh، پروفایل‌ها |
| [`ci-cd.md`](./ci-cd.md) | GitHub Actions: CI، deploy با SSH، secretها، rollback خودکار |
| [`quality.md`](./quality.md) | gatesهای lint/test/build و CI |

---

## نقشهٔ سرویس‌ها

```
Browser → Nginx (:NGINX_PORT, default 8080)
  /api/* → backend:5000 (prefix حذف)
  /*     → frontend:3000
postgres:5432, redis:6379 (داخلی)
```

فقط Nginx پورت میزبان را منتشر می‌کند.

## به‌روزرسانی

- سرویس جدید → `docker.md` + `docker-compose*.yml`

</div>
