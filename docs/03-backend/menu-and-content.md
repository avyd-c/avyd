# منو و محتوا

<div dir="rtl">

## مسیرها

`/menu`, `/category`, `/item` — `backend/src/menu/`.

## قابلیت‌ها

- ساخت/ویرایش/حذف منو، دسته، آیتم با تصویر، قیمت، توضیح.
- ترجمهٔ چندزبانه (`fa`, `en`, `ar`, `tr`) — `menu-languages.ts`.
- شش تم: `classic`, `midnight`, `garden`, `ocean`, `blossom`, `sunset` — `menu-themes.ts`.
- ظاهر سفارشی‌پذیر: `accent` (هشت رنگ) و `cardStyle` (`list`/`grid`/`compact`)؛ مقدار خالی یعنی «تم تعیین می‌کند» — `menu-appearance.ts`.
- آدرس عمومی slug دار (`/menu/public/:slug`).
- گزینه‌های آیتم (option groups, priceDelta) — issue #125/#127 (باز).
- رسپه (Recipe) متصل به انبار — `inventory/schemas/recipe.schema.ts`.

## مدل داده

- `Menu`, `Category`, `Item`, `Translation` — `backend/src/menu/schemas/`.

## به‌روزرسانی

- فیلد جدید در Item/Menu → این سند + `data-model.md` + `05-api/endpoints.md`

</div>
