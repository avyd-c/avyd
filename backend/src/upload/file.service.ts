import { Injectable, Optional } from '@nestjs/common';
import { StorageService } from '../storage/storage.service';
import { IMAGE_VARIANTS, addVariantSuffix } from './image-variants';

/**
 * File facade over the storage layer. Historical callers pass any recorded
 * path spelling (`./uploads/...`, `uploads/...`); the storage layer
 * canonicalizes to one key and contains every operation under the uploads
 * root (local) or bucket (S3), so an absolute path can never escape again.
 */
@Injectable()
export class FileService {
  // Default keeps `new FileService()` working in the colocated spec while the
  // module injects the shared singleton.
  constructor(
    @Optional() private readonly storage: StorageService = new StorageService(),
  ) {}

  async deleteFile(filePath: string): Promise<void> {
    if (!filePath) return;
    await this.storage.delete(filePath);
    // The `thumb`/`medium` siblings share the basename; delete them with the
    // original so replacing or removing an image never leaves orphan bytes.
    // Missing variants are a no-op in StorageService, so this stays best-effort.
    await Promise.all(
      IMAGE_VARIANTS.map(({ suffix }) =>
        this.storage
          .delete(addVariantSuffix(filePath, suffix))
          .catch(() => undefined),
      ),
    );
  }

  async fileExists(filePath: string): Promise<boolean> {
    if (!filePath) return false;
    return this.storage.exists(filePath);
  }
}
