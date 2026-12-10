import { describe, expect, it } from "vitest";
import { objectToFormData } from "./utils";
import { cerateMenuSchema } from "../features/menu/schemas";

const GALLERY_PATH = "./uploads/menus/gallery.png";

describe("objectToFormData image fields (#28)", () => {
  it("appends a File as a multipart file part", () => {
    const file = new File(["x"], "menu.jpg", { type: "image/jpeg" });
    const value = objectToFormData({ image: file }).get("image");
    expect(value).toBeInstanceOf(File);
    expect((value as File).name).toBe("menu.jpg");
  });

  it("appends a gallery path string verbatim", () => {
    expect(objectToFormData({ image: GALLERY_PATH }).get("image")).toBe(
      GALLERY_PATH
    );
  });

  it("schema and body builder agree on a gallery path", () => {
    const parsed = cerateMenuSchema.parse({
      name: "منوی ناهار",
      languages: ["fa"],
      image: GALLERY_PATH,
    });
    expect(objectToFormData(parsed).get("image")).toBe(GALLERY_PATH);
  });

  it("schema and body builder agree on a fresh File", () => {
    const file = new File(["x"], "menu.jpg", { type: "image/jpeg" });
    const parsed = cerateMenuSchema.parse({
      name: "منوی ناهار",
      languages: ["fa"],
      image: file,
    });
    expect(objectToFormData(parsed).get("image")).toBeInstanceOf(File);
  });
});
