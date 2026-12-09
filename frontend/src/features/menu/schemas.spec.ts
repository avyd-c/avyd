import { describe, expect, it } from "vitest";
import { cerateItemSchema, updateItemSchema } from "./schemas";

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
