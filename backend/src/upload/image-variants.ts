/**
 * Derivative sizes generated for every stored image, in pixels (longest side).
 *
 * The client asks for `thumb` in small frames (48–200px) and `medium` for the
 * large menu card; the original stays the fallback for old files that predate
 * these variants. The suffix is part of the filename, so no schema column and
 * no backfill is needed: a stored path plus the suffix is the variant path.
 */
export const IMAGE_VARIANTS = [
  { suffix: 'thumb', max: 320 },
  { suffix: 'medium', max: 800 },
] as const;

export type ImageVariant = (typeof IMAGE_VARIANTS)[number]['suffix'];

/**
 * `uploads/media/<id>.jpg` + `thumb` -> `uploads/media/<id>.thumb.jpg`.
 *
 * Keeps the directory and the extension so `StorageService` resolves the same
 * root; a path with no extension gets the suffix appended instead.
 *
 * MIRROR: `frontend/src/libs/menu-image.ts` builds the same URL from a stored
 * path. The two suffix rules must stay identical — change both, and keep the
 * case list in `image-variants.spec.ts` / `menu-image.spec.ts` in sync.
 */
export function addVariantSuffix(pathOrKey: string, suffix: string): string {
  const slash = Math.max(
    pathOrKey.lastIndexOf('/'),
    pathOrKey.lastIndexOf('\\'),
  );
  const dot = pathOrKey.lastIndexOf('.');
  if (dot <= slash) return `${pathOrKey}.${suffix}`;
  return `${pathOrKey.slice(0, dot)}.${suffix}${pathOrKey.slice(dot)}`;
}
