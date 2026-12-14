import { describe, expect, it } from "vitest";
import { createPublicComplaintSchema } from "./public-schema";
import { notifyComplaintSchema, updateComplaintSchema } from "./schemas";
import {
  COMPLAINT_MESSAGES_FA,
  COMPLAINT_MESSAGE_KEYS,
  complaintValidationMessages,
  mergeComplaintMessages,
  type ComplaintValidationMessages,
} from "./messages";
import { PUBLIC_STRINGS } from "@/features/i18n/public-strings";

const VALID = {
  slug: "cafe-avyd",
  type: "service",
  text: "مشکل جدی در سفارش",
  contact: "",
  orderId: "",
};

const INVALID = {
  slug: "",
  type: "",
  text: "کوتاه",
  contact: "x".repeat(101),
  orderId: "not-a-uuid",
};

/** Message key → the form field whose error carries it. */
const FIELD_BY_KEY: Record<keyof ComplaintValidationMessages, string> = {
  slug_required: "slug",
  type_required: "type",
  text_min: "text",
  text_max: "text",
  contact_max: "contact",
  order_id_invalid: "orderId",
};

/** Field path → first message zod reports for that field. */
function errorsFor(
  data: Record<string, unknown>,
  lang: string,
): Record<string, string> {
  const result = createPublicComplaintSchema(lang).safeParse({
    ...VALID,
    ...data,
  });
  if (result.success) return {};
  return Object.fromEntries(
    result.error.issues.map((issue) => [String(issue.path[0]), issue.message]),
  );
}

describe("createPublicComplaintSchema (#122)", () => {
  it("keeps the Persian messages verbatim", () => {
    const messages = errorsFor(INVALID, "fa");
    expect(messages.slug).toBe("شناسه منو الزامی است");
    expect(messages.type).toBe("نوع شکایت را انتخاب کنید");
    expect(messages.text).toBe("متن شکایت حداقل ۱۰ حرف باشد");
    expect(messages.contact).toBe("راه ارتباطی حداکثر ۱۰۰ حرف باشد");
    expect(messages.orderId).toBe("شناسه معتبر نیست");
    expect(errorsFor({ text: "x".repeat(2001) }, "fa").text).toBe(
      "متن شکایت حداکثر ۲۰۰۰ حرف باشد",
    );
  });

  it("speaks English on an English menu", () => {
    const messages = errorsFor(INVALID, "en");
    expect(messages.slug).toBe("The menu link is required");
    expect(messages.type).toBe(PUBLIC_STRINGS.en.complaint_type_placeholder);
    expect(messages.text).toBe(
      "The complaint text must be at least 10 characters",
    );
    expect(messages.contact).toBe(
      "The contact info must be at most 100 characters",
    );
    expect(messages.orderId).toBe("The id is not valid");
    expect(errorsFor({ text: "x".repeat(2001) }, "en").text).toBe(
      "The complaint text must be at most 2000 characters",
    );
  });

  it("translates every overlay key for ar and tr", () => {
    for (const lang of ["ar", "tr"] as const) {
      const shortMessages = errorsFor(INVALID, lang);
      const longMessages = errorsFor({ text: "x".repeat(2001) }, lang);
      expect(shortMessages.type, `${lang}.type`).toBe(
        PUBLIC_STRINGS[lang].complaint_type_placeholder,
      );
      for (const key of COMPLAINT_MESSAGE_KEYS) {
        // `type` intentionally comes from the shared dictionary.
        if (key === "type_required") continue;
        const messages = key === "text_max" ? longMessages : shortMessages;
        expect(messages[FIELD_BY_KEY[key]], `${lang}.${key}`).toBeTruthy();
        expect(messages[FIELD_BY_KEY[key]], `${lang}.${key}`).not.toBe(
          COMPLAINT_MESSAGES_FA[key],
        );
      }
    }
  });

  it("accepts a valid complaint and empty optional fields", () => {
    expect(createPublicComplaintSchema("en").safeParse(VALID).success).toBe(
      true,
    );
    expect(
      createPublicComplaintSchema("fa").safeParse({
        ...VALID,
        orderId: "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
      }).success,
    ).toBe(true);
  });
});

describe("complaint owner schemas", () => {
  const ID = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";

  it("accepts a UUID complaint id for update and notify", () => {
    expect(updateComplaintSchema.safeParse({ complaintId: ID }).success).toBe(
      true,
    );
    expect(notifyComplaintSchema.safeParse({ complaintId: ID }).success).toBe(
      true,
    );
  });

  it("rejects a malformed or missing complaint id", () => {
    for (const bad of [{ complaintId: "not-a-uuid" }, { complaintId: "" }, {}]) {
      expect(updateComplaintSchema.safeParse(bad).success).toBe(false);
      expect(notifyComplaintSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("keeps reply/status optional on update", () => {
    const parsed = updateComplaintSchema.safeParse({
      complaintId: ID,
      reply: "پاسخ",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.status).toBeUndefined();
      expect(parsed.data.reply).toBe("پاسخ");
    }
  });
});

describe("complaintValidationMessages", () => {
  it("falls back to Persian for an unknown or missing language", () => {
    expect(complaintValidationMessages("de")).toEqual(COMPLAINT_MESSAGES_FA);
    expect(complaintValidationMessages(undefined)).toEqual(
      COMPLAINT_MESSAGES_FA,
    );
  });

  it("keeps the base value for a missing or blank translation", () => {
    expect(mergeComplaintMessages(COMPLAINT_MESSAGES_FA, undefined)).toEqual(
      COMPLAINT_MESSAGES_FA,
    );
    expect(
      mergeComplaintMessages(COMPLAINT_MESSAGES_FA, { text_min: "" }).text_min,
    ).toBe(COMPLAINT_MESSAGES_FA.text_min);
    expect(
      mergeComplaintMessages(COMPLAINT_MESSAGES_FA, { text_max: "  " })
        .text_max,
    ).toBe(COMPLAINT_MESSAGES_FA.text_max);
    expect(
      mergeComplaintMessages(COMPLAINT_MESSAGES_FA, {
        contact_max: "Contact too long",
      }).contact_max,
    ).toBe("Contact too long");
  });

  it("never yields an empty message in any language", () => {
    for (const lang of ["fa", "en", "ar", "tr", "xx"]) {
      const messages = complaintValidationMessages(lang);
      for (const key of COMPLAINT_MESSAGE_KEYS) {
        expect(messages[key].trim(), `${lang}.${key}`).not.toBe("");
      }
    }
  });
});
