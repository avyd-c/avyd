import { publicStrings } from "@/features/i18n/public-strings";

/**
 * Validation messages for the public complaint form, in the menu's language.
 *
 * WHY THIS TABLE EXISTS: the shared `PublicStrings` dictionary carries the
 * complaint form's labels but no complaint validation keys, so the schema used
 * to hardcode Persian messages and an English menu rejected the form in
 * Persian. `fa` below is the verbatim wording that was hardcoded, so a Persian
 * visitor sees no change; `en` / `ar` / `tr` overlay it, and every missing or
 * blank entry falls back to Persian instead of blanking the error.
 */
export interface ComplaintValidationMessages {
  slug_required: string;
  type_required: string;
  text_min: string;
  text_max: string;
  contact_max: string;
  order_id_invalid: string;
}

/** Persian is the source of truth: the exact strings the schema hardcoded. */
export const COMPLAINT_MESSAGES_FA: ComplaintValidationMessages = {
  slug_required: "شناسه منو الزامی است",
  type_required: "نوع شکایت را انتخاب کنید",
  text_min: "متن شکایت حداقل ۱۰ حرف باشد",
  text_max: "متن شکایت حداکثر ۲۰۰۰ حرف باشد",
  contact_max: "راه ارتباطی حداکثر ۱۰۰ حرف باشد",
  order_id_invalid: "شناسه معتبر نیست",
};

export const COMPLAINT_MESSAGE_KEYS = Object.keys(
  COMPLAINT_MESSAGES_FA,
) as (keyof ComplaintValidationMessages)[];

/**
 * Per-language overlays. Deliberately `Partial`: a language may translate only
 * some keys, and the merge below keeps Persian for the rest.
 */
const TRANSLATIONS: Record<string, Partial<ComplaintValidationMessages>> = {
  en: {
    slug_required: "The menu link is required",
    text_min: "The complaint text must be at least 10 characters",
    text_max: "The complaint text must be at most 2000 characters",
    contact_max: "The contact info must be at most 100 characters",
    order_id_invalid: "The id is not valid",
  },
  ar: {
    slug_required: "معرّف القائمة مطلوب",
    text_min: "يجب أن يكون نص الشكوى 10 أحرف على الأقل",
    text_max: "يجب ألا يتجاوز نص الشكوى 2000 حرف",
    contact_max: "يجب ألا تتجاوز وسيلة التواصل 100 حرف",
    order_id_invalid: "المعرّف غير صالح",
  },
  tr: {
    slug_required: "Menü kimliği gerekli",
    text_min: "Şikayet metni en az 10 karakter olmalıdır",
    text_max: "Şikayet metni en fazla 2000 karakter olabilir",
    contact_max: "İletişim bilgisi en fazla 100 karakter olabilir",
    order_id_invalid: "Kimlik geçerli değil",
  },
};

/**
 * Overlay `overlay` on `base`, keeping `base` for every missing or blank entry.
 *
 * Exported so the fallback rule is testable on its own; the entry point is
 * {@link complaintValidationMessages}.
 */
export function mergeComplaintMessages(
  base: ComplaintValidationMessages,
  overlay: Partial<ComplaintValidationMessages> | null | undefined,
): ComplaintValidationMessages {
  const merged = { ...base };
  if (!overlay) return merged;
  for (const key of COMPLAINT_MESSAGE_KEYS) {
    const value = overlay[key];
    if (typeof value === "string" && value.trim()) merged[key] = value.trim();
  }
  return merged;
}

/**
 * Messages for `lang`; an unknown language or a missing translation falls back
 * to Persian, never to an empty message.
 */
export function complaintValidationMessages(
  lang: string | null | undefined,
): ComplaintValidationMessages {
  const messages = mergeComplaintMessages(
    COMPLAINT_MESSAGES_FA,
    lang ? TRANSLATIONS[lang] : undefined,
  );
  // The type prompt already exists in the shared dictionary, so prefer it:
  // the select placeholder and its validation error cannot drift apart.
  const typePrompt = publicStrings(lang).complaint_type_placeholder;
  return {
    ...messages,
    type_required: typePrompt.trim() ? typePrompt : messages.type_required,
  };
}
