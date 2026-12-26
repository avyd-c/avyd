// upload.service.ts
import {
  Injectable,
  BadRequestException,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import { randomUUID } from 'crypto';
import { MultipartFile } from '@fastify/multipart';
import sharp from 'sharp';
import type { Sharp } from 'sharp';
import { StorageService, toStorageKey } from '../storage/storage.service';
import { MAX_UPLOAD_BYTES } from './upload-limits';
import { IMAGE_VARIANTS, addVariantSuffix } from './image-variants';

export interface UploadedFile {
  filename: string;
  mimetype: string;
  size: number;
  path: string;
  width?: number;
  height?: number;
}

const MIME_TO_EXTENSION: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

@Injectable()
export class UploadService {
  private readonly allowedMimeTypes: string[] = [
    'image/jpeg',
    'image/png',
    'image/webp',
  ];
  private readonly maxSize: number = MAX_UPLOAD_BYTES; // ۵ مگابایت
  private readonly minDimension = 100;
  private readonly maxDimension = 6000;
  private readonly maxSide = 1600;
  private readonly logger = new Logger(UploadService.name);

  // `storage` has a default so the colocated spec can keep `new
  // UploadService()` while the module injects the shared singleton.
  constructor(
    private readonly storage: StorageService = new StorageService(),
  ) {}

  async uploadSingle(
    part: MultipartFile,
    uploadPath: string,
  ): Promise<UploadedFile> {
    this.validateFile(part.mimetype, part.file.truncated);

    const rawBuffer = await part.toBuffer();
    this.validateFileSize(rawBuffer);
    await this.validateImageBuffer(rawBuffer, part.mimetype);

    const { buffer, width, height } = await this.optimizeImage(
      rawBuffer,
      part.mimetype,
    );

    const safeFilename = this.generateSafeFilename(part.mimetype);
    const savedPath = await this.saveFile(
      uploadPath,
      safeFilename,
      buffer,
      part.mimetype,
    );
    await this.saveVariants(uploadPath, safeFilename, buffer, part.mimetype);

    return {
      filename: safeFilename,
      mimetype: part.mimetype,
      size: buffer.length,
      path: savedPath,
      width,
      height,
    };
  }

  async uploadMultiple(
    req: FastifyRequest,
    uploadPath: string,
  ): Promise<UploadedFile[]> {
    const parts = req.parts();
    const results: UploadedFile[] = [];

    for await (const part of parts) {
      if (part.type === 'file') {
        this.validateFile(part.mimetype, part.file.truncated);

        const buffers: Buffer[] = [];
        for await (const chunk of part.file) {
          buffers.push(chunk as Buffer);
        }

        const rawBuffer = Buffer.concat(buffers);
        this.validateFileSize(rawBuffer);
        await this.validateImageBuffer(rawBuffer, part.mimetype);

        const { buffer, width, height } = await this.optimizeImage(
          rawBuffer,
          part.mimetype,
        );

        const safeFilename = this.generateSafeFilename(part.mimetype);
        const savedPath = await this.saveFile(
          uploadPath,
          safeFilename,
          buffer,
          part.mimetype,
        );
        await this.saveVariants(
          uploadPath,
          safeFilename,
          buffer,
          part.mimetype,
        );

        results.push({
          filename: safeFilename,
          mimetype: part.mimetype,
          size: buffer.length,
          path: savedPath,
          width,
          height,
        });
      }
    }

    if (results.length === 0) {
      throw new BadRequestException('upload.process_failed');
    }

    return results;
  }

  /**
   * Validate dimensions and compress/optimize the image.
   * - Auto-rotates by EXIF, resizes longest side to 1600px max (no upscale).
   * - Re-encodes with sensible quality to keep uploads light.
   */
  private async optimizeImage(
    buffer: Buffer,
    mimetype: string,
  ): Promise<{ buffer: Buffer; width: number; height: number }> {
    let pipeline = sharp(buffer, { failOn: 'none' }).rotate();
    let width = 0;
    let height = 0;
    try {
      const metadata = await pipeline.metadata();
      width = metadata.width ?? 0;
      height = metadata.height ?? 0;
    } catch {
      throw new BadRequestException('upload.process_failed');
    }
    if (!width || !height) {
      throw new BadRequestException('upload.invalid_dimensions');
    }
    if (width < this.minDimension || height < this.minDimension) {
      throw new BadRequestException('upload.image_too_small');
    }
    if (width > this.maxDimension || height > this.maxDimension) {
      throw new BadRequestException('upload.image_too_large');
    }

    const longest = Math.max(width, height);
    if (longest > this.maxSide) {
      pipeline = pipeline.resize({
        width: width >= height ? this.maxSide : undefined,
        height: height > width ? this.maxSide : undefined,
        fit: 'inside',
        withoutEnlargement: true,
      });
    }

    try {
      // `resolveWithObject` returns the output dimensions from the same pass:
      // no second decode of the encoded buffer just to read its size.
      const { data, info } = await this.applyFormat(
        pipeline,
        mimetype,
      ).toBuffer({ resolveWithObject: true });
      return {
        buffer: data,
        width: info.width ?? width,
        height: info.height ?? height,
      };
    } catch {
      throw new BadRequestException('upload.process_failed');
    }
  }

  /** One owner for the output format/quality, shared by the original and its variants. */
  private applyFormat(pipeline: Sharp, mimetype: string): Sharp {
    if (mimetype === 'image/jpeg') {
      return pipeline.jpeg({ quality: 82, progressive: true });
    }
    if (mimetype === 'image/png') {
      return pipeline.png({ compressionLevel: 9, palette: true });
    }
    if (mimetype === 'image/webp') {
      return pipeline.webp({ quality: 82 });
    }
    return pipeline;
  }

  /**
   * Best-effort `thumb`/`medium` siblings written next to the original under
   * deterministic names (`<uuid>.thumb.<ext>`). A stored path alone is enough
   * to build their URL, so no schema column and no backfill is needed.
   *
   * Fail-open on purpose: the original is already stored and the client falls
   * back to it, so a derivative failure must not lose the upload.
   */
  private async saveVariants(
    uploadPath: string,
    filename: string,
    buffer: Buffer,
    mimetype: string,
  ): Promise<void> {
    for (const { suffix, max } of IMAGE_VARIANTS) {
      try {
        const variant = await this.applyFormat(
          sharp(buffer, { failOn: 'none' }).resize({
            width: max,
            height: max,
            fit: 'inside',
            withoutEnlargement: true,
          }),
          mimetype,
        ).toBuffer();
        await this.saveFile(
          uploadPath,
          addVariantSuffix(filename, suffix),
          variant,
          mimetype,
        );
      } catch (error) {
        this.logger.warn(
          `image variant ${suffix} failed for ${filename}: ${String(error)}`,
        );
      }
    }
  }

  private validateFile(mimetype: string, truncated: boolean): void {
    if (!this.allowedMimeTypes.includes(mimetype)) {
      throw new BadRequestException('upload.invalid_type');
    }
    if (truncated) {
      throw new BadRequestException('upload.upload_aborted');
    }
  }

  private async validateImageBuffer(
    buffer: Buffer,
    mimetype: string,
  ): Promise<void> {
    const expectedFormat =
      mimetype === 'image/jpeg'
        ? 'jpeg'
        : mimetype === 'image/png'
          ? 'png'
          : mimetype === 'image/webp'
            ? 'webp'
            : null;
    let metadata: { format?: string };
    try {
      metadata = await sharp(buffer).metadata();
    } catch {
      throw new BadRequestException('upload.invalid_type');
    }
    if (!metadata.format || metadata.format !== expectedFormat) {
      throw new BadRequestException('upload.invalid_type');
    }
  }

  private validateFileSize(buffer: Buffer): void {
    if (buffer.length > this.maxSize) {
      throw new BadRequestException('upload.too_large');
    }
  }

  private generateSafeFilename(mimetype: string): string {
    const ext = MIME_TO_EXTENSION[mimetype] ?? '.jpg';
    return `${randomUUID()}${ext}`;
  }

  private async saveFile(
    uploadPath: string,
    filename: string,
    buffer: Buffer,
    mimetype: string,
  ): Promise<string> {
    try {
      // `uploadPath` is a legacy tree (`./uploads/media`, ...). The canonical
      // key strips the root (`media/<uuid>.jpg`); the storage layer owns the
      // bytes on either driver and returns the public `uploads/<key>` path.
      const prefix = toStorageKey(uploadPath);
      const key = prefix ? `${prefix}/${filename}` : filename;
      return await this.storage.save(key, buffer, mimetype);
    } catch (error) {
      if (error instanceof InternalServerErrorException) throw error;
      throw new InternalServerErrorException('upload.save_failed', {
        cause: error,
      });
    }
  }
}
