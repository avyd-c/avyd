import { HttpException, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import sharp from 'sharp';
import type { Sharp } from 'sharp';

/** Declared upload mimetypes the blog accepts (sniffed format must agree). */
const ALLOWED_DECLARED_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp']);

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_PIXELS = 20_000_000;

export interface StoredBlogMedia {
  assetId: string;
  objectKey: string;
  mime: string;
  byteSize: number;
  width: number;
  height: number;
}

/**
 * Blog media bytes. Files live flat in `BLOG_ASSET_DIR` (default
 * `./blog-uploads`) named `<uuid>.webp`; the database row stores the same
 * basename as its objectKey. Every upload is re-encoded to webp with EXIF
 * stripped (sharp rotate/resize/webp), so neither metadata nor the
 * declared mimetype of the client is trusted — the sniffed format decides.
 */
@Injectable()
export class BlogMediaService {
  private assetDir(): string {
    return path.resolve(process.env.BLOG_ASSET_DIR || './blog-uploads');
  }

  async processAndStore(
    buffer: Buffer,
    declaredMime: string,
  ): Promise<StoredBlogMedia> {
    if (!ALLOWED_DECLARED_MIMES.has(declaredMime)) {
      throw new HttpException('blog.asset_type_not_allowed', 415);
    }
    if (buffer.length > MAX_BYTES) {
      throw new HttpException('blog.asset_too_large', 413);
    }

    let metadata: Awaited<ReturnType<Sharp['metadata']>>;
    try {
      metadata = await sharp(buffer).metadata();
    } catch {
      throw new HttpException('blog.asset_invalid_image', 400);
    }
    if (!metadata.format || !ALLOWED_FORMATS.has(metadata.format)) {
      throw new HttpException('blog.asset_type_not_allowed', 415);
    }
    if (!metadata.width || !metadata.height) {
      throw new HttpException('blog.asset_invalid_image', 400);
    }
    if (metadata.width * metadata.height > MAX_PIXELS) {
      throw new HttpException('blog.asset_too_large', 413);
    }

    let encoded: {
      data: Buffer;
      info: { width: number; height: number };
    };
    try {
      encoded = await sharp(buffer)
        .rotate()
        .resize({
          width: 2560,
          height: 2560,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality: 82 })
        .toBuffer({ resolveWithObject: true });
    } catch {
      throw new HttpException('blog.asset_invalid_image', 400);
    }

    const assetId = randomUUID();
    const objectKey = `${assetId}.webp`;
    const dir = this.assetDir();
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, objectKey), encoded.data);

    return {
      assetId,
      objectKey,
      mime: 'image/webp',
      byteSize: encoded.data.length,
      width: encoded.info.width,
      height: encoded.info.height,
    };
  }

  /** Read bytes by objectKey. Basename only — a key can never traverse. */
  async read(objectKey: string): Promise<Buffer> {
    return fs.readFile(path.join(this.assetDir(), path.basename(objectKey)));
  }

  /** Delete bytes by objectKey; a missing file is not an error. */
  async delete(objectKey: string): Promise<void> {
    try {
      await fs.unlink(path.join(this.assetDir(), path.basename(objectKey)));
    } catch {
      // Already gone (or never written): cleanup must not fail the caller.
    }
  }
}
