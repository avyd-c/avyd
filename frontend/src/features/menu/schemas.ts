import { z } from "zod";
import { MENU_THEMES, SLUG_PATTERN } from "./themes";
import { MENU_ACCENT_INPUTS, MENU_CARD_STYLE_INPUTS } from "./appearance";
import { MENU_LANGUAGE_CODES, type TranslationEntry } from "./languages";

export const menuLangSchema = z.enum(MENU_LANGUAGE_CODES as [string, ...string[]], {
  error: "زبان معتبر انتخاب کنید",
});

export const menuTranslationSchema = z.object({
  lang: menuLangSchema,
  name: z.string().max(80).optional().default(""),
  description: z.string().max(500).optional().default(""),
});

export const categoryTranslationSchema = z.object({
  lang: menuLangSchema,
  name: z.string().min(1, "نام ترجمه را وارد کنید"),
});

export const itemTranslationSchema = z.object({
  lang: menuLangSchema,
  name: z
    .string()
    .max(80, "نام ترجمه حداکثر ۸۰ کاراکتر باشد")
    .optional()
    .default(""),
  description: z
    .string()
    .max(500, "توضیحات ترجمه حداکثر ۵۰۰ کاراکتر باشد")
    .optional()
    .default(""),
});

const menuLanguagesSchema = z.array(menuLangSchema).min(1, "حداقل یک زبان انتخاب کنید").max(8).optional();

const translationsArray = (schema: z.ZodTypeAny) =>
  z.array(schema).max(8).optional().default([]);

export { menuLanguagesSchema, translationsArray };

export const slugSchema = z
  .string()
  .min(3, "نشانی حداقل ۳ کاراکتر باشد")
  .max(60, "نشانی حداکثر ۶۰ کاراکتر باشد")
  .regex(
    SLUG_PATTERN,
    "نشانی فقط می‌تواند شامل حروف کوچک انگلیسی، عدد و خط تیره باشد"
  );

export const themeSchema = z.enum(MENU_THEMES, {
  error: "قالب انتخاب‌شده معتبر نیست",
});

/**
 * The two appearance overrides. Optional on the wire: an absent value means
 * "keep the stored one", and the `auto` sentinel means "the theme decides"
 * (stored as null) so an override can be cleared. Responses only ever carry an
 * id or null, never `auto`.
 */
export const accentSchema = z
  .enum(MENU_ACCENT_INPUTS, { error: "رنگ انتخاب‌شده معتبر نیست" })
  .optional();

export const cardStyleSchema = z
  .enum(MENU_CARD_STYLE_INPUTS, { error: "سبک نمایش انتخاب‌شده معتبر نیست" })
  .optional();

/**
 * Body of `POST /menu/translate` — the text to translate and the pair of
 * languages to move it between. Both ends are `MenuLanguageCode` values, the
 * same set `menuLangSchema` validates the editor against.
 */
export interface MenuTranslateArgs {
  text: string;
  from: string;
  to: string;
}

/**
 * `data` of the `POST /menu/translate` envelope. `text` is the translation, not
 * the input: the caller writes it into the field with `setValue`, after
 * checking it is non-empty — an envelope with no `data` is a failure dressed as
 * a success and must not blank the field.
 */
export interface MenuTranslateResult {
  text: string;
  from: string;
  to: string;
}

/**
 * Body of `POST /menu/translate-menu` — the menu to translate and the one
 * language everything should land in.
 */
export interface MenuTranslateMenuArgs {
  id: string;
  to: string;
}

/**
 * The refreshed menu tree the pass answers with — field-for-field the shape
 * `GET /menu/:id` already returns (`menuSlice`'s `menuType`), which is what
 * lets the slice store it without a refetch.
 */
export interface MenuTranslatedTree {
  id: string;
  name: string;
  userId: string;
  image: string;
  slug: string;
  theme: string;
  accent?: string | null;
  cardStyle?: string | null;
  description: string;
  languages: string[];
  defaultLanguage: string;
  translations?: TranslationEntry[];
  lang?: string;
  categoriesCount: number;
  itemsCount: number;
  categories: {
    id: string;
    name: string;
    image: string;
    translations?: TranslationEntry[];
    items: {
      id: string;
      name: string;
      description: string;
      price: number;
      available: boolean;
      image: string;
      translations?: TranslationEntry[];
    }[];
  }[];
}

/**
 * `data` of the `POST /menu/translate-menu` envelope: the refreshed menu tree
 * plus the pass counters. `remaining` is what is still untranslated — a pass
 * is capped, so a large menu finishes over several passes and the caller
 * keeps going while it is above zero.
 */
export interface MenuTranslateMenuSummary {
  menu: MenuTranslatedTree;
  translated: number;
  failed: number;
  remaining: number;
  target: string;
}

export const descriptionSchema = z
  .string()
  .max(500, "توضیحات حداکثر ۵۰۰ کاراکتر باشد");

/**
 * One image field, two wire states (#28): a freshly picked `File` is uploaded
 * by the multipart interceptor, while a gallery pick is already a stored
 * repo-relative path and travels as a plain string. An empty string means "no
 * image", so the union keeps its message Persian for a missing value, an
 * empty path and a wrong type alike — never Zod's English "expected file".
 */
export const galleryImageSchema = (message: string) =>
  z.union([z.file(), z.string().min(1, message)], { error: message });

export const cerateMenuSchema = z.object({
  name: z.string().min(2, "نام منو حداقل ۲ کاراکتر باشد").max(80),
  image: galleryImageSchema("تصویر منو الزامی است"),
  slug: slugSchema.optional(),
  theme: themeSchema.optional(),
  accent: accentSchema,
  cardStyle: cardStyleSchema,
  description: descriptionSchema.optional(),
  languages: menuLanguagesSchema,
  defaultLanguage: menuLangSchema.optional(),
  translations: translationsArray(menuTranslationSchema),
});
export const updateMenuSchema = z.object({
  id: z.string(),
  name: z.string().min(2, "نام منو حداقل ۲ کاراکتر باشد").max(80).optional(),
  image: galleryImageSchema("تصویر منو الزامی است").optional(),
  slug: slugSchema.optional(),
  theme: themeSchema.optional(),
  accent: accentSchema,
  cardStyle: cardStyleSchema,
  description: descriptionSchema.optional(),
  languages: menuLanguagesSchema,
  defaultLanguage: menuLangSchema.optional(),
  translations: translationsArray(menuTranslationSchema),
});

export const cerateCategorySchema = z.object({
  menuId: z.string(),
  name: z.string().min(2, "نام دسته حداقل ۲ کاراکتر باشد"),
  image: galleryImageSchema("تصویر دسته الزامی است"),
  translations: translationsArray(categoryTranslationSchema),
});
export const updateCategorySchema = z.object({
  categoryId: z.string(),
  name: z.string().min(2, "نام دسته حداقل ۲ کاراکتر باشد").optional(),
  image: galleryImageSchema("تصویر دسته الزامی است").optional(),
  translations: translationsArray(categoryTranslationSchema),
});

export const cerateItemSchema = z.object({
  categoryId: z.string(),
  name: z
    .string()
    .min(2, "نام آیتم حداقل ۲ کاراکتر باشد")
    .max(80, "نام آیتم حداکثر ۸۰ کاراکتر باشد"),
  // The wire has no minimum on `description` — "" and an absent key are both a
  // valid request. `.optional().default("")` keeps the parsed type `string`, so
  // `objectToFormData` always sends the key instead of silently dropping it.
  description: descriptionSchema.optional().default(""),
  // `@IsInt() @Min(0)` on the wire: a decimal typed on a Persian keyboard
  // («۱۲٫۵») must fail here with a Persian message, not as a server 400 —
  // `PriceField` already folds Persian/Arabic digits to a Latin number.
  price: z
    .coerce.number({ message: "قیمت معتبر نیست" })
    .int("قیمت باید عدد صحیح باشد")
    .min(0, "قیمت معتبر نیست"),
  available: z.boolean(),
  // ONE image per item. `CreateItemDto.image` is `@IsNotEmpty()`: a fresh
  // upload arrives here as a File (the multipart interceptor rewrites the file
  // part named `image` into the path it stored), while a gallery pick arrives
  // as the stored path string of an existing asset (#118) — one path shared
  // across items is safe behind the reference-counted delete (#115).
  image: z.union([z.file(), z.string().min(1, "انتخاب عکس برای آیتم الزامی است")], {
    error: "انتخاب عکس برای آیتم الزامی است",
  }),
  translations: translationsArray(itemTranslationSchema),
});
export const updateItemSchema = z.object({
  itemId: z.string(),
  name: z.string().min(2, "نام آیتم حداقل ۲ کاراکتر باشد").optional(),
  // Same rule as create: the wire (`UpdateItemDto.description`) is
  // `@IsOptional() @IsString()` with no minimum, so an empty description is a
  // valid edit and the field is labelled «(اختیاری)». No `.max()` here —
  // the update DTO carries no length limit, so capping it client-side would
  // refuse a value the server accepts.
  description: z.string().optional(),
  price: z.coerce
    .number({ message: "قیمت معتبر نیست" })
    .int("قیمت باید عدد صحیح باشد")
    .min(0, "قیمت معتبر نیست")
    .optional(),
  available: z.boolean().optional(),
  // A union because the wire accepts three states, all of them legitimate:
  // a File replaces the image, the item's current path string keeps it as-is,
  // and an absent key (a cleared field) keeps whatever the backend already
  // has. There is no remove-image action — an empty string reads as "no image
  // supplied" server-side, so the form drops the key instead of sending it.
  image: z.union([z.file(), z.string()]).optional(),
  translations: translationsArray(itemTranslationSchema),
});

export type cerateMenuValues = z.infer<typeof cerateMenuSchema>;
export type updateMenuValues = z.infer<typeof updateMenuSchema>;

export type cerateCategoryValues = z.infer<typeof cerateCategorySchema>;
export type updateCategoryValues = z.infer<typeof updateCategorySchema>;

export type cerateItemValues = z.infer<typeof cerateItemSchema>;
export type updateItemValues = z.infer<typeof updateItemSchema>;

// Input types (form raw values before zod coercion/defaults).
// Use as: useForm<cerateItemInput, unknown, cerateItemValues>
export type cerateItemInput = z.input<typeof cerateItemSchema>;
export type updateItemInput = z.input<typeof updateItemSchema>;
export type cerateCategoryInput = z.input<typeof cerateCategorySchema>;
export type updateCategoryInput = z.input<typeof updateCategorySchema>;
export type cerateMenuInput = z.input<typeof cerateMenuSchema>;
export type updateMenuInput = z.input<typeof updateMenuSchema>;
