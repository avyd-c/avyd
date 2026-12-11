/**
 * Decisions for the table-QR page (#117).
 *
 * The page is a view over these helpers: no QR is rendered or printed before
 * the requested menu has arrived with a non-empty slug, the external QR image
 * is only requested for a non-empty payload, and the table list is clamped.
 * Pure on purpose so vitest covers every rule without a DOM.
 */

import { getPublicMenuUrl } from "@/libs/menu-image";

/** The slice fields this page needs; structural so features never import the store. */
export interface QrMenu {
  id: string;
  slug: string;
  name: string;
}

export type QrPageState = "loading" | "ready" | "error";

export interface QrPageInput {
  menu: QrMenu | null;
  menuId: string;
  pending: boolean;
  error: unknown;
}

export const MAX_QR_TABLES = 100;

/**
 * Three-state machine for the page.
 *
 * `ready` wins over `pending`/`error` once the store already holds THIS menu
 * with a usable slug: a refetch must not blank a printable sheet, and a cached
 * payload for another menu id never counts. Once nothing is pending, a
 * matching menu with a blank slug OR a stale payload for another menu is an
 * error (retry is honest) rather than an endless skeleton.
 */
export function qrPageState({
  menu,
  menuId,
  pending,
  error,
}: QrPageInput): QrPageState {
  const sameMenu = menu !== null && menuId !== "" && menu.id === menuId;
  if (sameMenu && menu.slug.trim() !== "") return "ready";
  if (pending) return "loading";
  if (error || sameMenu || (menu !== null && menuId !== "")) return "error";
  return "loading";
}

/** 1..100 table numbers; a bad count still renders one table. */
export function tableNumbers(count: number): number[] {
  const floored = Number.isFinite(count) ? Math.floor(count) : 1;
  const total = Math.max(1, Math.min(floored, MAX_QR_TABLES));
  return Array.from({ length: total }, (_, index) => index + 1);
}

/**
 * Absolute storefront URL for one table, or `""` when the slug is blank (so a
 * QR can never be built from an empty slug). An empty origin keeps the path
 * relative, which is what the server render sees.
 */
export function menuTableUrl(
  origin: string,
  slug: string,
  table: number
): string {
  const clean = slug.trim();
  if (!clean) return "";
  const base = origin.trim().replace(/\/+$/, "");
  return `${base}${getPublicMenuUrl(clean, table)}`;
}

/** api.qrserver.com URL for the payload; `""` when there is nothing to encode. */
export function qrImageSrc(data: string, size = 180): string {
  const payload = data.trim();
  if (!payload) return "";
  return `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&data=${encodeURIComponent(
    payload
  )}`;
}
