# انبار و رسپه (Inventory)

<div dir="rtl">

## مسیرها

`/inventory`, `/recipe` — `backend/src/inventory/`.

## قابلیت‌ها

- کالا (InventoryItem)، دستهٔ کالا، واحد پایه.
- batch (StockBatch) — موجودی دسته‌بوده.
- ورود/مصرف/اصلاح موجودی، مصرف FIFO.
- تراکنش ممیزی immutable (اصلاح = سند جدید).
- ارزش‌گذاری، هشدار کمبود و انقضا.
- Import/Export CSV — issue #112/#113/#114 (باز).
- رسپه (Recipe) + نسخه‌بندی (RecipeVersion) + هزینهٔ تمام‌شده.

## مدل داده

- `InventoryItem`, `StockBatch`, `InventoryTransaction`, `Recipe`, `RecipeVersion`.

## به‌روزرسانی

- فیلد جدید → این سند + `data-model.md`

</div>
