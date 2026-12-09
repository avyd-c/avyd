# قرارداد پاسخ (Response Contract)

<div dir="rtl">

## شکل پاسخ

همهٔ پاسخ‌ها (موفق و ناموفق) شکل یکسان دارند:

```json
{ "success": true, "data": { ... }, "message": "پیام i18n", "statusCode": 200 }
```

## موفق

- `success: true`, `data` پر، `message` از i18n، `statusCode` = HTTP status (POST پیش‌فرض 201، سایر متدها 200؛ مگر `@HttpCode` صریح).

## ناموفق

- `success: false`, `data: null`, `message` از i18n، `statusCode` = HTTP status.

## کنترلر

کنترلرها `{ data, message }` یا string برمی‌گردانند؛ `ResponseInterceptor` پوشش را می‌سازد.

## فیلتر استثنا

`AllExceptionsFilter` همهٔ استثناها را می‌گیرد و به همان پوشش برمی‌گرداند.
پیام‌های class-validator با `', '` جمع می‌شوند.

## فرانت‌اند

`ApiResponse<T>` در `frontend/src/types/api.ts` — unwrap می‌کند.

## به‌روزرسانی

- تغییر پوشش → این سند + `contract.md` + `frontend/src/types/api.ts`

</div>
