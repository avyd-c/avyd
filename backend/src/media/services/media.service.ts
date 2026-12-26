import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';
import { FileService } from '../../upload/file.service';
import { UploadContext } from '../../upload/upload-context';
import { StorageService } from '../../storage/storage.service';
import { PlanLimitsService } from '../../subscription/services/plan-limits.service';
import { isUniqueViolation } from '../../common/prisma/prisma-errors';
import { CreateMediaDto } from '../dto/create-media.dto';
import { ListMediaQueryDto } from '../dto/list-media-query.dto';
import { MEDIA_MIME_TYPES, MediaMimeType } from '../media-mime-types';
import type { Media } from '../../generated/prisma/client';
import { toUuidOrNull } from '../../common/utils/uuid';
import { MediaRepository } from './media.repository';

/**
 * Exact inverse of `MIME_TO_EXTENSION` (upload.service.ts:24-28). The upload
 * layer only ever writes .jpg/.png/.webp (`generateSafeFilename` defaults to
 * `.jpg` for anything unexpected), so the default mirrors that rather than
 * rejecting.
 */
const EXTENSION_TO_MIME: Record<string, MediaMimeType> = {
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

/**
 * Absolute form of the `./uploads` tree. Every path the interceptor writes
 * lands under here — `./uploads/media` for the media library itself and
 * `./uploads/logos`, `./uploads/menus/...` for the five pre-existing upload
 * locations — and `remove()` later hands the stored path to
 * `FileService.deleteFile`, which resolves and unlinks with no containment of
 * its own — so `create()` is the only place that can pin one. Filenames are
 * `randomUUID()` (`upload.service.ts`), so a row can only ever point at a
 * path its own owner was just handed by the interceptor, never at a guessed
 * foreign file.
 */
const UPLOADS_ROOT = path.resolve('./uploads');

/** True when `resolved` is a file anywhere inside the uploads tree. */
function isInsideUploadsRoot(resolved: string): boolean {
  return resolved.startsWith(UPLOADS_ROOT + path.sep);
}

/** The wire shape of a Media record. Every response that carries one uses this. */
export interface MediaView {
  id: string;
  owner: string;
  filename: string;
  mimetype: string;
  size: number;
  width: number;
  height: number;
  /** Always present, `null` when unset. */
  folder: string | null;
  /** Always present, `[]` when unset. */
  tags: string[];
  /** Repo-relative; the frontend builds the URL as API_URL + '/' + path. */
  path: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

function num(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(
    private readonly mediaRepo: MediaRepository,
    private readonly fileService: FileService,
    // Default keeps manual `new MediaService(repo, files)` working in specs;
    // the module injects the shared singleton.
    private readonly storage: StorageService = new StorageService(),
    // Optional so older manual constructions keep working: without it the
    // env floor below is the only ceiling; with it the plan ceiling applies.
    private readonly planLimits?: PlanLimitsService,
  ) {}

  // ------------------------------------------------------------ public flows

  /**
   * Records one uploaded file.
   *
   * `UploadFormInterceptor` forwards only `{ path }` of the uploaded part, so
   * everything else is derived from the written file. `size`/`width`/`height`
   * describe the STORED image (post-resize), which is what the UI will render,
   * not the bytes the client sent.
   */
  async create(userId: string, dto: CreateMediaDto): Promise<MediaView> {
    const filePath = dto.file;
    if (!filePath) {
      throw new BadRequestException('media.file_required');
    }

    const filename = path.basename(filePath);
    const mimetype = EXTENSION_TO_MIME[path.extname(filename).toLowerCase()];
    const resolved = path.resolve(filePath);

    // `file` is only trustworthy when the interceptor wrote it. A multipart
    // request can send `file` as an ordinary FIELD instead of a file part, and
    // `UploadFormInterceptor` forwards any field verbatim into the dto — so
    // without this check a caller could store `../../..` as `media.path` and
    // have `remove()` pass it to `FileService.deleteFile`, deleting any file
    // the process can write. Pin it to the uploads tree before touching the fs.
    if (!isInsideUploadsRoot(resolved)) {
      throw new BadRequestException('media.file_required');
    }

    // Request-bound claim check: any authenticated user can name any path
    // under `./uploads`, so containment alone would let one tenant claim —
    // and later delete — a file another tenant's request just uploaded. When
    // the interceptor ran (context active), the path must be one it wrote on
    // this request. With no context (unit tests, non-multipart callers) the
    // root check above is the only guard.
    if (UploadContext.isActive() && !UploadContext.has(filePath)) {
      throw new BadRequestException('media.file_required');
    }

    // Everything under the root was written by `UploadService`, whose allowlist
    // is exactly `MEDIA_MIME_TYPES`. An unknown extension therefore means the
    // path did not come from the upload pipeline; reject rather than default —
    // storing a `.gif` labelled `image/jpeg` is a data-integrity lie. The
    // column is a plain String (MIME values contain `/`), so this allowlist is
    // the only runtime validation the write has.
    if (!mimetype || !MEDIA_MIME_TYPES.includes(mimetype)) {
      throw new BadRequestException('media.file_required');
    }

    let size: number;
    let width: number;
    let height: number;
    try {
      if (this.storage.driver === 's3') {
        // Object storage holds the bytes — the local tree has no copy.
        const bytes = await this.storage.read(filePath);
        size = bytes.length;
        const metadata = await sharp(bytes).metadata();
        width = num(metadata.width);
        height = num(metadata.height);
      } else {
        size = fs.statSync(resolved).size;
        const metadata = await sharp(resolved).metadata();
        width = num(metadata.width);
        height = num(metadata.height);
      }
    } catch {
      // The interceptor wrote this file moments ago, but it can be gone before
      // this runs (a concurrent delete, a lost mount). ENOENT or an undecodable
      // file is a bad request, not a 500: `AllExceptionsFilter` would otherwise
      // answer with a bare Error and no i18n key.
      throw new BadRequestException('media.file_required');
    }

    if (size <= 0 || width <= 0 || height <= 0) {
      // The columns require all three positive, so letting a zero through would
      // fail the database write and surface as an unhandled 500.
      throw new BadRequestException('media.file_required');
    }

    // Per-owner storage quota (env floor; the plan ceiling in
    // `PlanLimitsService` refines this when the subscription module is the
    // caller). Answered as 413 with a translated key, like the multipart
    // fileSize limit — the client already handles that shape.
    if (this.planLimits) {
      // Plan ceiling (403 + upgrade target) with the env as the fallback
      // inside `assertStorageQuota`; a plan denial carries `requiredPlan`.
      await this.planLimits.assertStorageQuota(userId, size);
    } else {
      const quota = Number(process.env.MEDIA_MAX_BYTES_PER_OWNER);
      if (Number.isFinite(quota) && quota > 0) {
        const usage = await this.mediaRepo.statsByOwner(userId);
        if (usage.bytes + size > quota) {
          throw new PayloadTooLargeException('media.storage_quota_exceeded');
        }
      }
    }

    // `ownerId` comes from the JWT payload and never from the body: the
    // multipart request has no owner field and the DTO declares none.
    // `path` is unique, so a retried upload that races its own first insert
    // collides with P2002 instead of creating a duplicate row: return the
    // existing owned row rather than surfacing a 500 and orphaning the file.
    // A caller that cannot see the colliding row (another owner's path) keeps
    // the original error — the row is never leaked across tenants.
    try {
      const media = await this.mediaRepo.create({
        ownerId: userId,
        path: filePath,
        filename,
        mimetype,
        size: num(size),
        width,
        height,
        ...(dto.folder !== undefined ? { folder: dto.folder } : {}),
        tags: dto.tags ?? [],
      });

      return this.toView(media);
    } catch (err) {
      if (isUniqueViolation(err)) {
        const existing = await this.mediaRepo.findByPath(userId, filePath);
        if (
          existing &&
          toUuidOrNull(existing.ownerId) === toUuidOrNull(userId)
        ) {
          return this.toView(existing);
        }
      }
      throw err;
    }
  }

  async list(userId: string, query: ListMediaQueryDto) {
    const skip = (query.pageNumber - 1) * query.pageSize;
    const { items, total } = await this.mediaRepo.findByOwner(userId, {
      skip,
      limit: query.pageSize,
      search: query.search,
    });
    return { items: items.map((m) => this.toView(m)), total };
  }

  /** One owned file, or 404 (foreign ids report identically — never 403). */
  async getOne(userId: string, id: string): Promise<MediaView> {
    const media = await this.mediaRepo.findById(id);
    if (!media || toUuidOrNull(media.ownerId) !== toUuidOrNull(userId)) {
      throw new NotFoundException('media.media_not_found');
    }
    return this.toView(media);
  }

  /**
   * Total files, bytes and storage ceiling for one owner.
   *
   * `limitBytes` resolves exactly like `PlanLimitsService.assertStorageQuota`:
   * the plan's `storageBytes` first, the env ceiling only when the plan has no
   * ceiling. `null` means unlimited and `0` means storage is not part of the
   * plan — the two readings are never interchangeable, so this checks for
   * `null`/`undefined` explicitly instead of a truthiness shortcut.
   */
  async stats(
    userId: string,
  ): Promise<{ count: number; bytes: number; limitBytes: number | null }> {
    const usage = await this.mediaRepo.statsByOwner(userId);
    const limitBytes = await this.storageLimitBytes(userId);
    return { ...usage, limitBytes };
  }

  private async storageLimitBytes(userId: string): Promise<number | null> {
    let limit: number | null | undefined;
    if (this.planLimits) {
      const plan = await this.planLimits.resolvePlan(userId);
      limit = plan.limits.storageBytes;
    }
    if (limit === null || limit === undefined) {
      const env = Number(process.env.MEDIA_MAX_BYTES_PER_OWNER);
      return Number.isFinite(env) && env > 0 ? env : null;
    }
    return limit;
  }

  /**
   * Renames the folder label / tags of one owned file. The bytes, path and
   * dimensions are immutable — only the two library labels change.
   */
  async update(
    userId: string,
    dto: { id: string; folder?: string; tags?: string[] },
  ): Promise<MediaView> {
    const media = await this.mediaRepo.findById(dto.id);
    if (!media || toUuidOrNull(media.ownerId) !== toUuidOrNull(userId)) {
      throw new NotFoundException('media.media_not_found');
    }
    const updated = await this.mediaRepo.updateById(media.id, {
      ...(dto.folder !== undefined ? { folder: dto.folder } : {}),
      ...(dto.tags !== undefined ? { tags: dto.tags } : {}),
    });
    if (!updated) throw new NotFoundException('media.media_not_found');
    return this.toView(updated);
  }

  /**
   * Deletes one of the caller's files, row first and file second.
   *
   * Ordering is deliberate and load-bearing:
   *  1. ownership → 404. Never 403: a 403 would confirm the id exists.
   *  2. reference check → 409. It runs only after the 404, otherwise a foreign
   *     id would answer 409 where a nonexistent one answers 404, which is the
   *     same existence leak.
   *  3. row, then file. Deleting the row first means a crash in between leaves
   *     an orphan FILE rather than a dangling reference — the safe direction:
   *     nothing in the database ever points at a path whose row is gone, while
   *     a file without a row is just bytes no route serves. The file delete is
   *     best-effort (a missing file is already a silent no-op inside
   *     `FileService`; any other disk error is logged, not thrown), so the
   *     row — the source of truth — is never resurrected by a disk failure.
   */
  async remove(userId: string, id: string): Promise<string> {
    const media = await this.mediaRepo.findById(id);

    // Both "does not exist" and "belongs to someone else" report identically.
    // UUIDs are case-insensitive, so compare the normalized form.
    if (!media || toUuidOrNull(media.ownerId) !== toUuidOrNull(userId)) {
      throw new NotFoundException('media.media_not_found');
    }

    // Entity references come in two shapes: a current row stores this Media
    // id, a legacy row stores the path verbatim. On top of that, a second Media
    // row can claim the same file under a different spelling (`./uploads/...`
    // vs `uploads/...`) — deleting this row would then unlink bytes the other
    // row still names. Both checks run only after ownership is settled, so a
    // foreign id still reports 404 rather than 409.
    const [reference, claimedByOtherRow] = await Promise.all([
      this.mediaRepo.findReferencingEntity(media.id, media.path),
      this.mediaRepo.isPathClaimedByOtherRow(media.path, [media.id]),
    ]);
    if (reference || claimedByOtherRow) {
      throw new ConflictException('media.media_in_use');
    }

    await this.mediaRepo.deleteById(media.id);
    try {
      await this.fileService.deleteFile(media.path);
    } catch (err) {
      this.logger.warn(`delete file error: ${String(err)}`);
    }

    return media.id;
  }

  /**
   * Deletes a batch of the caller's files with the same ordering as `remove`,
   * resolved for the whole batch rather than row by row:
   *
   *  1. normalize and dedupe. A malformed UUID cannot exist, so it answers 404
   *     like any other id the caller cannot name.
   *  2. existence + ownership of EVERY id → 404. Foreign ids report exactly
   *     like missing ones, never 403.
   *  3. references of EVERY id → 409. This runs only after step 2, otherwise a
   *     batch mixing a foreign id and an in-use file would answer 409 where a
   *     nonexistent id answers 404 — the same existence leak `remove` avoids.
   *  4. one `deleteMany` (all rows or none), then best-effort file deletion per
   *     removed row, after the commit.
   *
   * Any failure in steps 1–3 leaves the batch untouched: a 404 or 409 never
   * deletes the unproblematic rows.
   */
  async removeMany(
    userId: string,
    ids: string[],
  ): Promise<{ deleted: number }> {
    const uniqueIds: string[] = [];
    for (const raw of ids) {
      const id = toUuidOrNull(raw);
      if (!id) throw new NotFoundException('media.media_not_found');
      if (!uniqueIds.includes(id)) uniqueIds.push(id);
    }

    const owned = await this.mediaRepo.findByIds(userId, uniqueIds);
    if (owned.length !== uniqueIds.length) {
      throw new NotFoundException('media.media_not_found');
    }

    const [referenced, claimed] = await Promise.all([
      this.mediaRepo.findReferencingIds(uniqueIds),
      Promise.all(
        owned.map((media) =>
          this.mediaRepo.isPathClaimedByOtherRow(media.path, uniqueIds),
        ),
      ),
    ]);
    if (referenced.size > 0 || claimed.some(Boolean)) {
      throw new ConflictException('media.media_in_use');
    }

    const deleted = await this.mediaRepo.deleteManyByIds(userId, uniqueIds);

    // The rows are committed, so the files are now unreachable: deletion is
    // best-effort per row exactly like `remove`. A missing file is already a
    // silent no-op inside FileService; any other disk error is logged, never
    // thrown, so one bad file cannot fail a batch the database already applied.
    for (const media of owned) {
      try {
        await this.fileService.deleteFile(media.path);
      } catch (err) {
        this.logger.warn(`delete file error: ${String(err)}`);
      }
    }

    return { deleted };
  }

  // ------------------------------------------------------------- projection

  private toView(media: Media): MediaView {
    return {
      id: media.id,
      owner: media.ownerId,
      filename: media.filename,
      mimetype: media.mimetype,
      size: num(media.size),
      width: num(media.width),
      height: num(media.height),
      folder: media.folder ?? null,
      tags: Array.isArray(media.tags) ? media.tags : [],
      path: media.path,
      createdAt: media.createdAt,
      updatedAt: media.updatedAt,
    };
  }
}
