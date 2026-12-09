/**
 * Builds the absolute URL for an uploaded file stored as a relative path
 * (e.g. `uploads/logos/x.png`). Behind Nginx the base is the relative `/api`
 * (baked at build time via VITE_API_URL); in dev it is the backend URL.
 * Keep relative-path construction — never hardcode a host.
 */
export function buildImageUrl(path: string): string {
  const base = import.meta.env.VITE_API_URL ?? "/api";
  return `${base}/${path}`;
}
