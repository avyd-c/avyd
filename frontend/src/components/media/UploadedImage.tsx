"use client";

import Image, { type ImageProps } from "next/image";
import { useEffect, useState } from "react";
import {
  getUploadUrl,
  getUploadVariantUrl,
  type UploadVariant,
} from "@/libs/menu-image";

interface UploadedImageProps extends Omit<ImageProps, "src" | "unoptimized"> {
  /** The stored upload path (`uploads/...`), never a built URL. */
  path: string;
  /** Which derivative to prefer; defaults to the small 320px sibling. */
  variant?: UploadVariant;
}

/**
 * An uploaded image rendered at the size the frame actually needs.
 *
 * The backend writes `thumb`/`medium` siblings next to every original, but a
 * file uploaded before those variants existed has no sibling. Asking for the
 * variant first and falling back to the original on error covers both without
 * a schema column or a backfill. `unoptimized` stays on because the Next
 * optimizer cannot fetch the relative `/api/uploads/...` path.
 *
 * Known limit: an image uploaded before the variants existed can 404 on the
 * server-rendered first paint before hydration attaches `onError`; a one-off
 * backfill is tracked separately.
 */
export function UploadedImage({
  path,
  variant = "thumb",
  alt,
  onError,
  ...rest
}: UploadedImageProps) {
  const original = getUploadUrl(path);
  const preferred = getUploadVariantUrl(path, variant);
  const [src, setSrc] = useState(preferred || original);

  useEffect(() => {
    setSrc(preferred || original);
  }, [preferred, original]);

  if (!original) return null;

  return (
    <Image
      {...rest}
      src={src}
      alt={alt}
      unoptimized
      onError={(event) => {
        if (src !== original) setSrc(original);
        onError?.(event);
      }}
    />
  );
}
