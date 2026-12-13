# Observability

<div dir="rtl">

پوشش فعلی (#210): لاگ JSON ساختاریافته با correlation id، متریک Prometheus روی مسیر داخلی،
آداپتور error-tracking و قواعد هشدار پیشنهادی. این سند برای اپراتور است.

## لاگ ساختاریافته

- هر درخواست یک `requestId` دارد: هدر `x-request-id` اگر شکل معتبری داشته باشد (۱ تا ۱۲۸
  کاراکتر از `[A-Za-z0-9._:-]`)، وگرنه UUID تازه. همان شناسه در `AuditLog.requestId` هم ثبت می‌شود؛
  چون از سمت کلاینت قابل انتخاب است، برای همبستگی لاگ/ممیزی است نه اثبات هویت.
- لاگ‌های درخواست (pino/Fastify) JSON هستند و با `redact`/serializer پاک‌سازی می‌شوند: کوکی‌ها،
  `authorization`، `set-cookie`، توکن‌ها، رمز/OTP، شماره تلفن، `authority`/`refId` هرگز چاپ نمی‌شوند.
  خطوط bootstrap خود Nest با Logger متنی خودش می‌آیند؛ JSON فقط برای لاگ‌های درخواست/خطاست.
- خطای ۵xx یک خط ساختاریافته با `method`، مسیر بدون query، `status`، `requestId` و
  `durationMs` می‌نویسد؛ ۴xx عمداً track نمی‌شود.

## متریک‌ها

مسیر: `GET /health/metrics` روی خود بک‌اند (همان سبک بدون احراز هویت `/health/ready`).
این مسیر از لبهٔ عمومی **بسته** است: `nginx/snippets/proxy-locations.conf` برای
`/api/health/metrics` صریحاً `404` برمی‌گرداند. برای scrape، از داخل شبکهٔ Docker یا از خود
سرور استفاده کنید:

```bash
docker compose exec backend node -e "fetch('http://127.0.0.1:5000/health/metrics').then(r=>r.text()).then(console.log)"
```

متریک‌های اصلی:

| متریک | برچسب‌ها | کاربرد |
| --- | --- | --- |
| `avyd_http_requests_total` | `method`, `route`, `status` | نرخ درخواست/خطا (route الگوی مسیر است، نه URL خام) |
| `avyd_http_request_duration_seconds` | `method`, `route`, `status` | هیستوگرام تأخیر |
| `avyd_http_requests_in_flight` | — | درخواست‌های هم‌زمان |
| `avyd_http_errors_total` | `method`, `route`, `status` | فقط 5xx |
| `process_*` / `nodejs_*` | — | پیش‌فرض prom-client |

برچسب‌ها کاردینالیتی پایین دارند: هرگز id سفارش/کاربر یا مسیر خام برچسب نمی‌شود.

## Error tracking

`ErrorTracker` یک اینترفیس با توکن DI است؛ پیاده‌سازی پیش‌فرض `StructuredLogErrorTracker`
همان خط JSON را روی stderr می‌نویسد (بدون SDK وابسته به فروشنده). برای اتصال به سرویس
خارجی، یک پیاده‌سازی جدید از این اینترفیس بسازید و `ERROR_TRACKER` را در
`backend/src/common/Common.module.ts` عوض کنید. `AllExceptionsFilter` هر 5xx را یک بار با
`requestId` و context پاک‌شده capture می‌کند.

## قواعد هشدار پیشنهادی

این‌ها **پیشنهاد** هستند، نه پیکربندی مستقر: در این تغییر هیچ scrape یا Alertmanager راه‌اندازی
نشده است. برای اجرا باید یک جمع‌کننده (Prometheus یا هر راه‌حل دیگر) روی `backend:5000/health/metrics`
از داخل شبکه scrape کند و این قواعد را بارگذاری کند.

| هشدار | شرط پیشنهادی | معنی |
| --- | --- | --- |
| `AvydHigh5xxRate` | `sum(rate(avyd_http_errors_total[5m])) / sum(rate(avyd_http_requests_total[5m])) > 0.05` برای ۱۰ دقیقه | نرخ خطای سرور پایدار |
| `AvydBackendDown` | `up{job="avyd-backend"} == 0` یا `GET /health/ready` غیر ۲۰۰ | فرآیند/دیتابیس/Redis |
| `AvydLatencyP95` | `histogram_quantile(0.95, sum(rate(avyd_http_request_duration_seconds_bucket[5m])) by (le)) > 2` | کندی |

> هشدار شکست jobهای دوره‌ای فعلاً متریک موفقیت ندارد؛ وقتی متریک job اضافه شد، قاعدهٔ آن هم
> اینجا اضافه می‌شود.

ورودی scrape (در صورت وجود scrape روی همان سرور): `http://backend:5000/health/metrics`
از داخل شبکهٔ `app`، یا `127.0.0.1:5000` روی سرور.

## محدودهٔ این تغییر

- tracing/APM کامل و لاگ‌اگریگیشن خارج نشده‌اند (خارج از Scope Issue).
- dashboards آماده نیست؛ متریک‌ها و قواعد بالا نقطهٔ شروع‌اند.

</div>
