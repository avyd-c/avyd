import z from "zod";
import { normalizeDigits } from "@/libs/price";

export const INVENTORY_UNITS = ["kg", "g", "liter", "ml", "عدد"] as const;
export type InventoryUnit = (typeof INVENTORY_UNITS)[number];

export const INVENTORY_UNIT_OPTIONS: { id: InventoryUnit; label: string }[] = [
  { id: "kg", label: "کیلوگرم (kg)" },
  { id: "g", label: "گرم (g)" },
  { id: "liter", label: "لیتر (L)" },
  { id: "ml", label: "میلی‌لیتر (ml)" },
  { id: "عدد", label: "عدد" },
];

export const unitLabel = (unit: string) =>
  INVENTORY_UNIT_OPTIONS.find((u) => u.id === unit)?.label ?? unit;

/** The unit without the Latin code in brackets, for inline form labels. */
export const unitShortLabel = (unit: string) =>
  unitLabel(unit).replace(/\s*\([^)]*\)$/, "");

export const CONSUME_TYPES = ["STOCK_OUT", "WASTE", "RETURN", "TRANSFER"] as const;

export const CONSUME_TYPE_OPTIONS: { id: string; label: string }[] = [
  { id: "STOCK_OUT", label: "خروج کالا" },
  { id: "WASTE", label: "ضایعات" },
  { id: "RETURN", label: "برگشت" },
  { id: "TRANSFER", label: "انتقال" },
];

export const consumeTypeLabel = (type: string) =>
  CONSUME_TYPE_OPTIONS.find((t) => t.id === type)?.label ??
  transactionTypeLabel(type);

export const TRANSACTION_TYPE_OPTIONS: { id: string; label: string }[] = [
  { id: "STOCK_IN", label: "ورود کالا" },
  { id: "STOCK_OUT", label: "خروج کالا" },
  { id: "RECIPE_CONSUMPTION", label: "مصرف رسپی" },
  { id: "SALE_CONSUMPTION", label: "مصرف فروش" },
  { id: "ADJUSTMENT", label: "اصلاح موجودی" },
  { id: "WASTE", label: "ضایعات" },
  { id: "RETURN", label: "برگشت" },
  { id: "TRANSFER", label: "انتقال" },
];

export const transactionTypeLabel = (type: string) =>
  TRANSACTION_TYPE_OPTIONS.find((t) => t.id === type)?.label ?? type;

/**
 * The backend returns a bare i18n key for a failed import row
 * (`inventory.invalid_unit`, …), never a rendered sentence. This is the one
 * place that turns those keys into a Persian reason for the import result
 * table; an unknown key is echoed rather than hidden. Keep the keys in sync
 * with backend/src/i18n/{fa,en}/inventory.json.
 */
const IMPORT_REASON_LABELS: Record<string, string> = {
  "inventory.invalid_quantity": "مقدار باید بزرگ‌تر از صفر باشد",
  "inventory.invalid_unit": "واحد انتخاب‌شده پشتیبانی نمی‌شود",
  "inventory.unit_mismatch": "واحد با واحد این کالا هم‌خوانی ندارد",
  "inventory.invalid_price": "قیمت معتبر نیست",
  "inventory.invalid_date": "تاریخ معتبر نیست",
  "inventory.item_not_found": "کالای انبار پیدا نشد",
  "inventory.no_fields_submitted": "داده‌ای برای ذخیره وجود نداشت",
};

export const importReasonLabel = (reason?: string | null) =>
  reason ? IMPORT_REASON_LABELS[reason] ?? reason : "—";

// ------------------------------------------------------------ inventory item

/**
 * The create form's warning threshold: an untouched box (empty string,
 * `null`, `undefined`, `NaN`) means «no threshold entered» and is omitted so
 * the server applies its own default — while an entered `0` (Latin or
 * Persian) stays an explicit zero. Entered text may be Persian digits with
 * the Arabic decimal separator («۲٫۵»); `normalizeDigits` reduces it to a
 * plain Latin number string first. `price.ts` only — importing `stock.ts`
 * here would cycle (it imports the unit options from this module).
 */
const optionalMinStockSchema = z.preprocess(
  (value: unknown) => {
    if (value === null || value === undefined) return undefined;
    if (typeof value === "number") {
      return Number.isNaN(value) ? undefined : value;
    }
    if (typeof value === "string") {
      const normalized = normalizeDigits(value);
      return normalized === "" ? undefined : Number(normalized);
    }
    return value;
  },
  z.number().min(0, "حد هشدار موجودی منفی نباشد").optional(),
);

export const createInventoryItemSchema = z.object({
  name: z.string().trim().min(1, "نام کالا را وارد کنید").max(120),
  unit: z.enum(INVENTORY_UNITS, { message: "واحد معتبر انتخاب کنید" }),
  minStock: optionalMinStockSchema,
  description: z.string().max(500).optional().default(""),
  allowNegative: z.boolean().default(false),
});

export type CreateInventoryItemValues = z.output<typeof createInventoryItemSchema>;
export type CreateInventoryItemInput = z.input<typeof createInventoryItemSchema>;

export const updateInventoryItemSchema = z.object({
  itemId: z.string().min(1),
  name: z.string().trim().min(1, "نام کالا را وارد کنید").max(120).optional(),
  minStock: z.coerce.number().min(0).optional(),
  minStockUnit: z.enum(INVENTORY_UNITS).optional(),
  description: z.string().max(500).optional(),
  isActive: z.boolean().optional(),
  allowNegative: z.boolean().optional(),
});

export type UpdateInventoryItemValues = z.output<typeof updateInventoryItemSchema>;
export type UpdateInventoryItemInput = z.input<typeof updateInventoryItemSchema>;

// ------------------------------------------------------------------ stock in

export const stockInSchema = z.object({
  itemId: z.string().min(1),
  qty: z.coerce.number({ message: "مقدار عددی وارد کنید" }).positive("مقدار باید بزرگ‌تر از صفر باشد"),
  unit: z.enum(INVENTORY_UNITS, { message: "واحد معتبر انتخاب کنید" }),
  unitPrice: z.coerce.number({ message: "قیمت عددی وارد کنید" }).min(0, "قیمت منفی نباشد"),
  batchNumber: z.string().max(60).optional().default(""),
  receivedAt: z.string().optional().default(""),
  expiryDate: z.string().optional().default(""),
  notes: z.string().max(500).optional().default(""),
});

export type StockInValues = z.output<typeof stockInSchema>;
export type StockInInput = z.input<typeof stockInSchema>;

// ------------------------------------------------------------------ consume

export const consumeSchema = z.object({
  itemId: z.string().min(1),
  qty: z.coerce.number({ message: "مقدار عددی وارد کنید" }).positive("مقدار باید بزرگ‌تر از صفر باشد"),
  unit: z.enum(INVENTORY_UNITS, { message: "واحد معتبر انتخاب کنید" }),
  type: z.enum(CONSUME_TYPES, { message: "نوع خروج معتبر انتخاب کنید" }),
  notes: z.string().max(500).optional().default(""),
});

export type ConsumeValues = z.output<typeof consumeSchema>;
export type ConsumeInput = z.input<typeof consumeSchema>;

// ------------------------------------------------------------------- adjust

export const adjustSchema = z.object({
  itemId: z.string().min(1),
  delta: z.coerce
    .number({ message: "مقدار عددی وارد کنید" })
    .refine((v) => v !== 0, "مقدار اصلاح صفر نباشد"),
  unit: z.enum(INVENTORY_UNITS, { message: "واحد معتبر انتخاب کنید" }),
  unitCost: z.coerce.number().min(0).optional(),
  notes: z.string().max(500).optional().default(""),
});

export type AdjustValues = z.output<typeof adjustSchema>;
export type AdjustInput = z.input<typeof adjustSchema>;

// ------------------------------------------------------------------- recipe

export const recipeIngredientSchema = z.object({
  inventoryItemId: z.string().min(1, "ماده اولیه را انتخاب کنید"),
  qty: z.coerce.number({ message: "مقدار عددی وارد کنید" }).positive("مقدار باید بزرگ‌تر از صفر باشد"),
  unit: z.enum(INVENTORY_UNITS, { message: "واحد معتبر انتخاب کنید" }),
  notes: z.string().max(300).optional().default(""),
});

export const upsertRecipeSchema = z.object({
  menuItemId: z.string().min(1),
  ingredients: recipeIngredientSchema.array().min(1, "حداقل یک ماده اولیه اضافه کنید"),
  notes: z.string().max(500).optional().default(""),
});

export type UpsertRecipeValues = z.output<typeof upsertRecipeSchema>;
export type UpsertRecipeInput = z.input<typeof upsertRecipeSchema>;

export const saleConsumeSchema = z.object({
  menuItemId: z.string().min(1),
  quantity: z.coerce.number().int().positive("تعداد باید حداقل ۱ باشد").default(1),
});

export type SaleConsumeValues = z.output<typeof saleConsumeSchema>;
export type SaleConsumeInput = z.input<typeof saleConsumeSchema>;

// ------------------------------------------------------------------ supplier

export const supplierSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "نام تأمین‌کننده حداقل ۲ حرف باشد")
    .max(120, "نام حداکثر ۱۲۰ حرف باشد"),
  phone: z.string().max(30, "شماره تماس حداکثر ۳۰ رقم باشد").optional().default(""),
  email: z
    .union([
      z.literal(""),
      z.email("ایمیل معتبر نیست").max(120, "ایمیل حداکثر ۱۲۰ حرف باشد"),
    ])
    .optional()
    .default(""),
  address: z.string().max(300, "آدرس حداکثر ۳۰۰ حرف باشد").optional().default(""),
  notes: z.string().max(500, "توضیحات حداکثر ۵۰۰ حرف باشد").optional().default(""),
  isActive: z.boolean().default(true),
});

export type SupplierValues = z.output<typeof supplierSchema>;
export type SupplierInput = z.input<typeof supplierSchema>;

// ------------------------------------------------------------------ import

export const importInventoryRowSchema = z.object({
  itemId: z.string().min(1).optional(),
  name: z.string().trim().min(1, "نام کالا را وارد کنید").max(120),
  unit: z.enum(INVENTORY_UNITS, { message: "واحد معتبر انتخاب کنید" }),
  minStock: z.coerce.number().min(0, "حد هشدار موجودی منفی نباشد").optional(),
  minStockUnit: z.enum(INVENTORY_UNITS).optional(),
  description: z.string().max(500, "توضیحات حداکثر ۵۰۰ حرف باشد").optional(),
  allowNegative: z.boolean().optional(),
});

export type ImportInventoryRowValues = z.output<typeof importInventoryRowSchema>;
export type ImportInventoryRowInput = z.input<typeof importInventoryRowSchema>;

export const importInventorySchema = z.object({
  items: importInventoryRowSchema
    .array()
    .min(1, "حداقل یک ردیف برای درون‌ریزی لازم است")
    .max(40, "حداکثر ۴۰ ردیف در هر درون‌ریزی مجاز است"),
});

export type ImportInventoryValues = z.output<typeof importInventorySchema>;
export type ImportInventoryInput = z.input<typeof importInventorySchema>;
