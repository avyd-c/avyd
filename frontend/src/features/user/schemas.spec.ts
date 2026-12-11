import { describe, expect, it } from "vitest";
import {
  businessSchema,
  editUserSchema,
  normalizePhoneDigits,
  profileSchema,
} from "./schemas";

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

const PHONE_MESSAGE = "شماره تلفن معتبر نیست (باید با 09 شروع شود)";
const validProfile = (phonenumber: string) => ({
  name: "محمد",
  phonenumber,
});

describe("normalizePhoneDigits (#36)", () => {
  it("folds Persian digits to ASCII", () => {
    expect(normalizePhoneDigits("۰۹۱۲۳۴۵۶۷۸۹")).toBe("09123456789");
  });

  it("folds Arabic-Indic digits to ASCII", () => {
    expect(normalizePhoneDigits("٠٩١٢٣٤٥٦٧٨٩")).toBe("09123456789");
  });

  it("folds mixed Persian, Arabic-Indic and ASCII digits", () => {
    expect(normalizePhoneDigits("۰91234٥۶۷8۹")).toBe("09123456789");
  });

  it("leaves non-digit characters untouched", () => {
    expect(normalizePhoneDigits("+۹۱۲-۳۴۵")).toBe("+912-345");
  });
});

describe("profileSchema phonenumber folds digits before validation (#36)", () => {
  for (const [label, input] of [
    ["Persian", "۰۹۱۲۳۴۵۶۷۸۹"],
    ["Arabic-Indic", "٠٩١٢٣٤٥٦٧٨٩"],
    ["mixed Persian/ASCII", "۰91234۵۶۷۸۹"],
  ] as const) {
    it(`accepts ${label} digits and outputs ASCII`, () => {
      const result = profileSchema.safeParse(validProfile(input));
      expect(result.success).toBe(true);
      if (result.success) expect(result.data.phonenumber).toBe("09123456789");
    });
  }

  it("keeps an already-ASCII phone unchanged", () => {
    const result = profileSchema.safeParse(validProfile("09123456789"));
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.phonenumber).toBe("09123456789");
  });

  for (const [label, input] of [
    ["short", "۰۹۱۲۳۴۵"],
    ["long", "۰۹۱۲۳۴۵۶۷۸۹۰"],
    ["wrong prefix", "۱۲۳۴۵۶۷۸۹۰۱"],
  ] as const) {
    it(`rejects a ${label} Persian-digit number with the unchanged message`, () => {
      const result = profileSchema.safeParse(validProfile(input));
      expect(result.success).toBe(false);
      expect(messages(result)).toContain(PHONE_MESSAGE);
    });
  }
});
