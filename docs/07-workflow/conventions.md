# قواعد (Conventions)

<div dir="rtl">

## بک‌اند

- `POST /create` + `POST /update` + `DELETE /:id` (نه PUT/PATCH).
- per-route `@UseGuards(JwtAuthGuard, RolesGuard)`.
- مالکیت در service با `NotFoundException`.
- DTO class-validator + `@Type(() => Number)`.
- بدون `enum` TS — const array + union.
- i18n keys flat/snake_case در هر دو locale.
- Fastify types only، بدون Swagger.
- spec colocated، test-first.

## فرانت‌اند

- فقط `src/libs/axios.ts`.
- نه `Authorization` header.
- calls در `store/<domain>/action.ts`.
- `createSlice` + `createAsyncThunk`.
- `pending`/`error` روی هر slice.
- `notifySuccess`/`notifyError`.
- Persian user-facing strings.
- `dark:` روی هر رنگ.
- RTL-aware.
- `cn()` naive join.
- بدون dependency جدید.
- بدون test framework.

## به‌روزرسانی

- تغییر قاعده → این سند + CONVENTIONS-*.md

</div>
