# قرارداد API (Contract)

<div dir="rtl">

## پوشش

نگاه کنید به [`response-contract.md`](./response-contract.md).

## احراز هویت

- کوکی HttpOnly (`accessToken`, `refreshToken`).
- هیچ هدر `Authorization` ارسال نمی‌شود (نه وب، نه اپ).
- `withCredentials: true` در axios.

## i18n

- فرانت‌اند `Accept-Language: fa` می‌فرستد.
- بک‌اند fallback `fa`، رزولوکنرها `?lang`, `x-lang`, `Accept-Language`.

## CORS

- `GET, POST, PUT, PATCH, DELETE` مجاز (`main.ts`، `credentials: true`).
- convention: `GET /`, `GET /:id`, `POST /create`, `POST /update`, `DELETE /:id`.

## Throttling

- opt-in: `ThrottlerSkipGuard` global، فقط مسیرهای دارای `@Throttle()` یا `@UseGuards(ThrottlerGuard)`.
- پیش‌فرض ۵ req/min.
- `POST /auth/refresh` → ۲۰/min.

## به‌روزرسانی

- تغییر wire → این سند + `endpoints.md` + `errors.md` + contract agent

</div>
