import { getErrorMessage, getHttpStatus } from "./api";

/**
 * Map an HTTP failure to a Persian, status-aware message for the UI.
 * Verbatim from `src/pages/UsersPage.tsx` — the reference pattern
 * (`admin/AGENTS.md` rule 10): 403/404/429 get a specific fallback,
 * everything else shows the backend message.
 */
export function statusMessage(err: unknown): string {
  const status = getHttpStatus(err);
  const backend = getErrorMessage(err);
  if (status === 403)
    return backend !== "خطای ناشناخته"
      ? backend
      : "دسترسی به این بخش ندارید.";
  if (status === 404)
    return backend !== "خطای ناشناخته" ? backend : "مورد یافت نشد.";
  if (status === 429)
    return backend !== "خطای ناشناخته"
      ? backend
      : "درخواست‌ها بیش از حد مجاز است. کمی صبر کنید.";
  return backend;
}
