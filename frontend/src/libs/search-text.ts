/**
 * The one normalization every search box in the editor shares, so a query
 * typed on an Arabic keyboard finds text typed on a Persian one (and the
 * other way round): Arabic yeh/kaf become their Persian forms, the
 * zero-width non-joiner becomes a space, runs of whitespace collapse, and
 * Latin letters fold to lower case. Digit scripts fold to Latin digits
 * («۲» finds "2") and tatweel/kashida (U+0640) is dropped, so a stretched
 * «قهــوه» still finds «قهوه».
 */
export function normalizeSearchText(
  value: string | null | undefined
): string {
  if (!value) return "";
  return value
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    // U+0640 ARABIC TATWEEL as a code point, for the same reason as U+200C
    // below: the invisible character must not hide in a regex literal.
    .split(String.fromCharCode(0x0640))
    .join("")
    // U+200C ZERO WIDTH NON-JOINER, written as a code point so the
    // invisible character never hides inside a regex literal.
    .split(String.fromCharCode(0x200c))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Whether `text` contains `query` after both sides are normalized. */
export function matchesSearchText(
  text: string | null | undefined,
  query: string | null | undefined
): boolean {
  const needle = normalizeSearchText(query);
  if (!needle) return true;
  return normalizeSearchText(text).includes(needle);
}
