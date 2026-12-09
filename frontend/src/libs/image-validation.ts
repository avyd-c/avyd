export const ALLOWED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export const MAX_IMAGE_SIZE_MB = 5;
export const MIN_IMAGE_DIMENSION = 100;
export const MAX_IMAGE_DIMENSION = 6000;

export interface ImageValidationOptions {
  maxSizeMB?: number;
  minDimension?: number;
  maxDimension?: number;
}

export interface ImageValidationError {
  code: "type" | "size" | "dimensions" | "unreadable";
  message: string;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} بایت`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} کیلوبایت`;
  return `${(kb / 1024).toFixed(1)} مگابایت`;
}

export function getImageDimensions(file: File): Promise<{
  width: number;
  height: number;
}> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const dims = { width: img.naturalWidth, height: img.naturalHeight };
      URL.revokeObjectURL(url);
      resolve(dims);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("unreadable"));
    };
    img.src = url;
  });
}

/**
 * Validate an image file: MIME type, size, then dimensions.
 * Returns `null` when valid, otherwise a localized error descriptor.
 */
export async function validateImageFile(
  file: File,
  options: ImageValidationOptions = {}
): Promise<ImageValidationError | null> {
  const {
    maxSizeMB = MAX_IMAGE_SIZE_MB,
    minDimension = MIN_IMAGE_DIMENSION,
    maxDimension = MAX_IMAGE_DIMENSION,
  } = options;

  if (
    !ALLOWED_IMAGE_TYPES.includes(
      file.type as (typeof ALLOWED_IMAGE_TYPES)[number]
    )
  ) {
    return {
      code: "type",
      message: "فرمت فایل نامعتبر است. فقط JPEG، PNG و WebP مجاز است.",
    };
  }

  if (file.size > maxSizeMB * 1024 * 1024) {
    return {
      code: "size",
      message: `حجم فایل زیاد است (${formatFileSize(file.size)}). حداکثر ${maxSizeMB} مگابایت مجاز است.`,
    };
  }

  try {
    const { width, height } = await getImageDimensions(file);
    if (width < minDimension || height < minDimension) {
      return {
        code: "dimensions",
        message: `تصویر خیلی کوچک است (${width}×${height}). حداقل ${minDimension}×${minDimension} پیکسل لازم است.`,
      };
    }
    if (width > maxDimension || height > maxDimension) {
      return {
        code: "dimensions",
        message: `تصویر خیلی بزرگ است (${width}×${height}). حداکثر ${maxDimension}×${maxDimension} پیکسل مجاز است.`,
      };
    }
  } catch {
    return {
      code: "unreadable",
      message: "فایل خوانده نشد. لطفاً یک تصویر سالم انتخاب کنید.",
    };
  }

  return null;
}
