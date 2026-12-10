import { describe, expect, it } from "vitest";
import { businessSchema, editUserSchema } from "./schemas";

const LOGO_INVALID = "لوگو معتبر نیست";
const GALLERY_PATH = "./uploads/logos/cafe.png";
const picked = new File(["x"], "logo.png", { type: "image/png" });

type Result = {
  success: boolean;
  error?: { issues: { message: string }[] };
};

const messages = (result: Result): string[] =>
  result.success || !result.error
    ? []
    : result.error.issues.map((issue) => issue.message);

describe("logo accepts File or gallery path (#28)", () => {
  for (const [name, schema, base] of [
    ["businessSchema", businessSchema, {}],
    [
      "editUserSchema",
      editUserSchema,
      { name: "محمد", phonenumber: "09123456789" },
    ],
  ] as const) {
    describe(name, () => {
      it("accepts a freshly picked File", () => {
        expect(schema.parse({ ...base, logo: picked }).logo).toBe(picked);
      });

      it("accepts a gallery path string", () => {
        expect(schema.parse({ ...base, logo: GALLERY_PATH }).logo).toBe(
          GALLERY_PATH
        );
      });

      it("accepts an empty string and an absent logo as 'no change'", () => {
        expect(schema.parse({ ...base, logo: "" }).logo).toBe("");
        expect(schema.parse(base).logo).toBeUndefined();
      });

      it("rejects a wrong type with the Persian message", () => {
        const result = schema.safeParse({ ...base, logo: 42 });
        expect(result.success).toBe(false);
        expect(messages(result)).toContain(LOGO_INVALID);
      });
    });
  }
});
