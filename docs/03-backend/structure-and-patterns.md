# ساختار و الگوهای بک‌اند

<div dir="rtl">

## ساختار ماژول

```
backend/src/<module>/
├── <module>.module.ts
├── <module>.controller.ts   (یا controllers/)
├── <module>.service.ts
├── <module>.repository.ts   (اختیاری)
├── dto/
├── schemas/
├── interfaces/
└── *.spec.ts               (colocated)
```

همه در `app.module.ts` ثبت شده‌اند. دو الگوی ساختاری:
- `menu/` و `inventory/` پوشهٔ `controller/` (مفرد) دارند.
- `order/` پوشهٔ `controllers/` (جمع) دارد.
- `auth/`, `user/`, `admin/` کاملاً تخت‌اند.

**همان الگوی ماژولی که ویرایش می‌کنید را تقلید کنید** — یکدست‌سازی نکنید.

---

## سه لایه

1. **Controller** — دریافت درخواست، اعمال گاردها، واگذاری به service، شکل‌دهی پاسخ با `ResponseFactory`.
2. **Service** — مالکیت، قواعد تجاری، شکل‌دهی.
3. **Repository/Model** — Prisma 7 + PostgreSQL.

---

## قواعد کلیدی

- `POST /create` + `POST /update` + `DELETE /:id` — هرگز `PUT`/`PATCH`.
- per-route `@UseGuards(JwtAuthGuard, RolesGuard)`.
- مالکیت در service با `NotFoundException` (هرگز 403).
- DTO با class-validator + `@Type(() => Number)` روی هر ورودی عددی.
- بدون `enum` تایپ‌اسکریپت — const array + union.
- i18n keys flat/snake_case در هر دو locale.
- Fastify types only، بدون Swagger.
- spec colocated، نوشته **قبل** از implementation، manual `setup()` + `as never`، با negative assertions.

---

## مرجع پیاده‌سازی

`backend/src/order/` — جدیدترین ماژول، کامل‌ترین لایه‌بندی، بهترین پوشش تست.
سراغ `order.controller.ts` و `order.service.ts` بروید.

---

## به‌روزرسانی

- افزودن ماژول → `app.module.ts` + این سند + `data-model.md`

</div>
