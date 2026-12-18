import { describe, expect, it } from "vitest";
import {
  businessSchema,
  changePasswordSchema,
  editUserSchema,
  forgotPasswordSchema,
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

// #205: the DTO rejects malformed working hours and unknown method values,
// so the form schema must too.
describe("business config schemas (#205)", () => {
  it("accepts valid ranges, including one crossing midnight", () => {
    expect(
      businessSchema.safeParse({
        workingHours: { sat: "09:00-18:00", mon: "18:00-02:00" },
      }).success
    ).toBe(true);
  });

  it("accepts a blank range (a cleared day) and an absent record", () => {
    expect(businessSchema.safeParse({ workingHours: { sat: "" } }).success).toBe(
      true
    );
    expect(businessSchema.safeParse({}).success).toBe(true);
  });

  it("rejects a malformed range and an unknown day", () => {
    expect(
      businessSchema.safeParse({ workingHours: { sat: "9-18" } }).success
    ).toBe(false);
    expect(
      businessSchema.safeParse({ workingHours: { xyz: "09:00-18:00" } }).success
    ).toBe(false);
  });

  it("accepts the method vocabularies and rejects unknown values", () => {
    expect(
      businessSchema.safeParse({
        ordering_methods: ["qr", "delivery"],
        payment_methods: ["cash", "wallet"],
      }).success
    ).toBe(true);
    expect(
      businessSchema.safeParse({ ordering_methods: ["telepathy"] }).success
    ).toBe(false);
    expect(
      businessSchema.safeParse({ payment_methods: ["bitcoin"] }).success
    ).toBe(false);
  });
});

describe("forgot-password step validates only its visible field (#367)", () => {
  it("accepts a valid new password without the invisible confirmPassword", () => {
    expect(
      forgotPasswordSchema.safeParse({ newPassword: "12345678" }).success
    ).toBe(true);
  });

  it("keeps the Persian minimum-length message for a short password", () => {
    const result = forgotPasswordSchema.safeParse({ newPassword: "123" });
    expect(result.success).toBe(false);
    expect(messages(result)).toContain(
      "رمز عبور جدید باید حداقل ۸ کاراکتر باشد"
    );
  });

  it("still requires confirmPassword on the change-password step", () => {
    expect(
      changePasswordSchema.safeParse({ newPassword: "12345678" }).success
    ).toBe(false);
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
