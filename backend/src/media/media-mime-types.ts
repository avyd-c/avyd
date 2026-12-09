/**
 * Image types a Media record may hold. Pure, no Nest dependencies.
 *
 * Deliberately identical to `UploadService.allowedMimeTypes`
 * (`src/upload/upload.service.ts:32-36`) — the upload layer already rejects
 * everything else before a file is ever written, so widening this set would
 * only let a Media row describe a file the upload pipeline cannot produce.
 * There is no TypeScript `enum` here by project rule: const array + union.
 */
export const MEDIA_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type MediaMimeType = (typeof MEDIA_MIME_TYPES)[number];
