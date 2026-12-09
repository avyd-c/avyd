# 05 — API

<div dir="rtl">

قرارداد HTTP بین بک‌اند و فرانت‌اند (و مصرف‌کننده‌های دیگر).

| سند | چه چیزی را پوشش می‌دهد |
| --- | --- |
| [`contract.md`](./contract.md) | قرارداد عمومی: پوشش، احراز هویت، i18n، CORS |
| [`response-contract.md`](./response-contract.md) | شکل دقیق پوشش پاسخ |
| [`endpoints.md`](./endpoints.md) | جدول کامل همهٔ مسیرها |
| [`errors.md`](./errors.md) | کدهای وضعیت، پیام‌ها، محدودسازی |
| [`assistant-tools.md`](./assistant-tools.md) | ابزارهای دستیار هوشمند |

---

## قواعد کلیدی

- پوشش یکسان: `{ success, data, message, statusCode }`.
- Auth در کوکی HttpOnly (نه هدر Authorization).
- i18n: `Accept-Language: fa` (فرانت‌اند).
- CORS: `GET, POST, PUT, PATCH, DELETE` (اما convention: POST /create, POST /update).
- Throttling opt-in (`ThrottlerSkipGuard`).

## به‌روزرسانی

- endpoint جدید → `endpoints.md` + `contract.md` (در صورت تغییر wire)

</div>
