import { describe, expect, it } from "vitest";
import {
  cerateCategorySchema,
  cerateItemSchema,
  cerateMenuSchema,
  updateCategorySchema,
  updateItemSchema,
  updateMenuSchema,
} from "./schemas";

const IMAGE_REQUIRED = "انتخاب عکس برای آیتم الزامی است";
const GALLERY_PATH = "./uploads/menus/categories/items/9f4c2a.png";

const baseCreate = {
  categoryId: "3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b",
  name: "پیتزا پپرونی",
  price: 120000,
  available: true,
};

const imageMessages = (result: { success: boolean; error?: { issues: { message: string }[] } }) => {
  if (result.success || !result.error) return [];
  return result.error.issues.map((i) => i.message);
};

describe("item price (wire: @IsInt() @Min(0))", () => {
  it("rejects a decimal price («۱۲٫۵» reaches the form as 12.5) on create and update", () => {
    const create = cerateItemSchema.safeParse({
      ...baseCreate,
      price: 12.5,
      image: new File(["x"], "pizza.jpg", { type: "image/jpeg" }),
    });
    expect(create.success).toBe(false);
    if (!create.success) {
      expect(create.error.issues.map((i) => i.message)).toContain(
        "قیمت باید عدد صحیح باشد"
      );
    }
    const update = updateItemSchema.safeParse({ itemId: "x", price: 0.5 });
    expect(update.success).toBe(false);
  });

  it("accepts zero and whole prices", () => {
    expect(
      cerateItemSchema.safeParse({
        ...baseCreate,
        price: 0,
        image: new File(["x"], "pizza.jpg", { type: "image/jpeg" }),
      }).success
    ).toBe(true);
    expect(updateItemSchema.safeParse({ itemId: "x", price: 80000 }).success).toBe(
      true
    );
  });
});

describe("cerateItemSchema image (#118: gallery pick without re-upload)", () => {
  it("accepts a freshly picked File", () => {
    const parsed = cerateItemSchema.parse({
      ...baseCreate,
      image: new File(["x"], "pizza.jpg", { type: "image/jpeg" }),
    });
    expect(parsed.image).toBeInstanceOf(File);
  });

  it("accepts a gallery path string", () => {
    const parsed = cerateItemSchema.parse({
      ...baseCreate,
      image: GALLERY_PATH,
    });
    expect(parsed.image).toBe(GALLERY_PATH);
  });

  it("rejects a missing image with the required message", () => {
    const result = cerateItemSchema.safeParse(baseCreate);
    expect(result.success).toBe(false);
    expect(imageMessages(result)).toContain(IMAGE_REQUIRED);
  });

  it("rejects an empty path string", () => {
    const result = cerateItemSchema.safeParse({
      ...baseCreate,
      image: "",
    });
    expect(result.success).toBe(false);
    expect(imageMessages(result)).toContain(IMAGE_REQUIRED);
  });
});

describe("updateItemSchema image (gallery re-point)", () => {
  it("keeps accepting a replacement File", () => {
    const parsed = updateItemSchema.parse({
      itemId: "3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b",
      image: new File(["x"], "new.png", { type: "image/png" }),
    });
    expect(parsed.image).toBeInstanceOf(File);
  });

  it("accepts a gallery path string", () => {
    const parsed = updateItemSchema.parse({
      itemId: "3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b",
      image: GALLERY_PATH,
    });
    expect(parsed.image).toBe(GALLERY_PATH);
  });

  it("accepts an absent image (keep current)", () => {
    const parsed = updateItemSchema.parse({
      itemId: "3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b",
    });
    expect(parsed.image).toBeUndefined();
  });
});

const MENU_REQUIRED = "تصویر منو الزامی است";
const CATEGORY_REQUIRED = "تصویر دسته الزامی است";
const ID = "3f1a2b3c-4d5e-4f60-8a9b-0c1d2e3f4a5b";
const baseMenu = { name: "منوی ناهار", languages: ["fa"] };
const baseCategory = { menuId: ID, name: "پیش غذا" };

describe("menu image accepts File or gallery path (#28)", () => {
  const picked = new File(["x"], "menu.jpg", { type: "image/jpeg" });

  it("create accepts a freshly picked File", () => {
    expect(cerateMenuSchema.parse({ ...baseMenu, image: picked }).image).toBe(
      picked
    );
  });

  it("create accepts a gallery path string", () => {
    expect(
      cerateMenuSchema.parse({ ...baseMenu, image: GALLERY_PATH }).image
    ).toBe(GALLERY_PATH);
  });

  it("create rejects a missing image with the Persian message", () => {
    const result = cerateMenuSchema.safeParse(baseMenu);
    expect(result.success).toBe(false);
    expect(imageMessages(result)).toContain(MENU_REQUIRED);
  });

  it("create rejects an empty path with the Persian message", () => {
    const result = cerateMenuSchema.safeParse({ ...baseMenu, image: "" });
    expect(result.success).toBe(false);
    expect(imageMessages(result)).toContain(MENU_REQUIRED);
  });

  it("update accepts File, path and absence", () => {
    expect(
      updateMenuSchema.parse({ id: ID, languages: ["fa"], image: picked }).image
    ).toBe(picked);
    expect(
      updateMenuSchema.parse({
        id: ID,
        languages: ["fa"],
        image: GALLERY_PATH,
      }).image
    ).toBe(GALLERY_PATH);
    expect(
      updateMenuSchema.parse({ id: ID, languages: ["fa"] }).image
    ).toBeUndefined();
  });

  it("update rejects an empty path with the Persian message", () => {
    const result = updateMenuSchema.safeParse({
      id: ID,
      languages: ["fa"],
      image: "",
    });
    expect(result.success).toBe(false);
    expect(imageMessages(result)).toContain(MENU_REQUIRED);
  });
});

describe("category image accepts File or gallery path (#28)", () => {
  const picked = new File(["x"], "cat.png", { type: "image/png" });

  it("create accepts a File and a gallery path", () => {
    expect(cerateCategorySchema.parse({ ...baseCategory, image: picked }).image).toBe(
      picked
    );
    expect(
      cerateCategorySchema.parse({ ...baseCategory, image: GALLERY_PATH }).image
    ).toBe(GALLERY_PATH);
  });

  it("create rejects a missing or empty image in Persian", () => {
    expect(imageMessages(cerateCategorySchema.safeParse(baseCategory))).toContain(
      CATEGORY_REQUIRED
    );
    expect(
      imageMessages(
        cerateCategorySchema.safeParse({ ...baseCategory, image: "" })
      )
    ).toContain(CATEGORY_REQUIRED);
  });

  it("update accepts File, path and absence, and rejects an empty path", () => {
    expect(
      updateCategorySchema.parse({ categoryId: ID, image: picked }).image
    ).toBe(picked);
    expect(
      updateCategorySchema.parse({ categoryId: ID, image: GALLERY_PATH }).image
    ).toBe(GALLERY_PATH);
    expect(updateCategorySchema.parse({ categoryId: ID }).image).toBeUndefined();
    expect(
      imageMessages(updateCategorySchema.safeParse({ categoryId: ID, image: "" }))
    ).toContain(CATEGORY_REQUIRED);
  });
});
