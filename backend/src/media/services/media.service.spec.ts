import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';
import { MediaService } from './media.service';
import { UploadContext } from '../../upload/upload-context';
import { plainToInstance } from 'class-transformer';
import { ListMediaQueryDto } from '../dto/list-media-query.dto';

// No real filesystem and no real image decoding: the service derives size from
// `fs.statSync` and dimensions from `sharp`, both of which must be doubles in
// a unit spec. `fs` is replaced rather than extended — a bare `{ statSync }`
// breaks nestjs-i18n's loader chain (readdirp/chokidar) at import time — so
// keep every other export real and swap just the one.
jest.mock('fs', () => {
  const actual = jest.requireActual<typeof import('fs')>('fs');
  return { ...actual, statSync: jest.fn() };
});
jest.mock('sharp', () => ({ __esModule: true, default: jest.fn() }));

const statSync = fs.statSync as unknown as jest.Mock;
const sharpMock = sharp as unknown as jest.Mock;

const ownerId = randomUUID();
const otherOwnerId = randomUUID();

/** What `sharp(path).metadata()` reports for the stored file. */
function stubSharp(width = 1200, height = 800) {
  const metadata = jest.fn().mockResolvedValue({ width, height });
  sharpMock.mockReturnValue({ metadata });
  return metadata;
}

/** Set `MEDIA_MAX_BYTES_PER_OWNER` for one test and hand back the undo. */
function withEnv(value: string | undefined): () => void {
  const prev = process.env.MEDIA_MAX_BYTES_PER_OWNER;
  if (value === undefined) delete process.env.MEDIA_MAX_BYTES_PER_OWNER;
  else process.env.MEDIA_MAX_BYTES_PER_OWNER = value;
  return () => {
    if (prev === undefined) delete process.env.MEDIA_MAX_BYTES_PER_OWNER;
    else process.env.MEDIA_MAX_BYTES_PER_OWNER = prev;
  };
}

/**
 * `planLimits` is the fourth constructor argument and stays optional: without
 * it only the env ceiling applies, which is the shape every older spec builds.
 */
function setup(planLimits?: { resolvePlan: jest.Mock }) {
  const mediaRepository = {
    create: jest.fn(),
    findById: jest.fn(),
    findByIds: jest.fn(),
    findByOwner: jest.fn(),
    findByPath: jest.fn(),
    findReferencingEntity: jest.fn(),
    findReferencingIds: jest.fn(),
    isPathClaimedByOtherRow: jest.fn().mockResolvedValue(false),
    deleteById: jest.fn(),
    deleteManyByIds: jest.fn(),
    statsByOwner: jest.fn().mockResolvedValue({ count: 0, bytes: 0 }),
    updateById: jest.fn(),
  };
  const fileService = { deleteFile: jest.fn() };
  const service = new MediaService(
    mediaRepository as never,
    fileService as never,
    undefined,
    planLimits as never,
  );
  return { service, mediaRepository, fileService };
}

/** A stored Media row, as `repository.create` / `findById` return it. */
function mediaDoc(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    ownerId,
    path: './uploads/media/0f9a.jpg',
    filename: '0f9a.jpg',
    mimetype: 'image/jpeg',
    size: 184320,
    width: 1200,
    height: 800,
    folder: 'menu',
    tags: ['hero'],
    createdAt: new Date('2026-10-09T12:00:00.000Z'),
    updatedAt: new Date('2026-10-09T12:00:00.000Z'),
    ...overrides,
  };
}

describe('MediaService', () => {
  // `setup()` rebuilds the service and its collaborators per test, but `statSync`
  // and `sharp` are module-level doubles (they must exist before the service
  // module is imported), so their call history is shared. Clearing it is the
  // one piece of state that has to persist across the describe block.
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('create', () => {
    it('rejects a request with no file part and persists no Media row', async () => {
      const ctx = setup();

      await expect(
        ctx.service.create(ownerId, { folder: 'menu' } as never),
      ).rejects.toThrow(BadRequestException);
      await expect(
        ctx.service.create(ownerId, { folder: 'menu' } as never),
      ).rejects.toThrow('media.file_required');

      expect(ctx.mediaRepository.create).not.toHaveBeenCalled();
      // No metadata was derived, so neither the disk nor sharp was touched.
      expect(statSync).not.toHaveBeenCalled();
      expect(sharpMock).not.toHaveBeenCalled();
    });

    it('rejects a `file` that resolves outside the uploads root', async () => {
      // A multipart request can send `file` as an ordinary field rather than a
      // file part, and UploadFormInterceptor forwards any field verbatim. Left
      // unchecked, `remove()` would hand that path to FileService.deleteFile,
      // which resolves and unlinks with no containment of its own — arbitrary
      // file deletion for any authenticated user.
      const ctx = setup();

      await expect(
        ctx.service.create(ownerId, {
          file: '../../../etc/passwd',
        } as never),
      ).rejects.toThrow('media.file_required');

      // Rejected before anything is persisted, probed or deleted.
      expect(ctx.mediaRepository.create).not.toHaveBeenCalled();
      expect(statSync).not.toHaveBeenCalled();
      expect(sharpMock).not.toHaveBeenCalled();
    });

    it('rejects a sibling directory that shares the uploads root prefix', async () => {
      // A naive `startsWith(UPLOADS_ROOT)` would let `./uploads-evil/x.jpg`
      // through; the separator is what makes the check a real boundary.
      const ctx = setup();

      await expect(
        ctx.service.create(ownerId, {
          file: './uploads-evil/x.jpg',
        } as never),
      ).rejects.toThrow('media.file_required');

      expect(ctx.mediaRepository.create).not.toHaveBeenCalled();
    });

    it('rejects an absolute path outside the uploads root', async () => {
      const ctx = setup();

      await expect(
        ctx.service.create(ownerId, {
          file: '/tmp/x.jpg',
        } as never),
      ).rejects.toThrow('media.file_required');

      expect(ctx.mediaRepository.create).not.toHaveBeenCalled();
      expect(statSync).not.toHaveBeenCalled();
    });

    it('records a logo the upload pipeline wrote outside the media directory', async () => {
      // Slice #117: the five existing upload locations (logos, menus, ...)
      // write beside `./uploads/media`, not inside it. Every interceptor
      // path is still contained by `./uploads`, so containment keeps holding
      // while those files become recordable.
      const ctx = setup();
      statSync.mockReturnValue({ size: 48210 });
      stubSharp(800, 800);
      ctx.mediaRepository.create.mockImplementation(
        (data: Record<string, unknown>) => Promise.resolve(mediaDoc(data)),
      );

      const view = await ctx.service.create(ownerId, {
        file: './uploads/logos/new.png',
      } as never);

      expect(ctx.mediaRepository.create).toHaveBeenCalledTimes(1);
      const calls = ctx.mediaRepository.create.mock.calls as [
        Record<string, unknown>,
      ][];
      const stored = calls[0][0];
      expect(stored.path).toBe('./uploads/logos/new.png');
      expect(stored.filename).toBe('new.png');
      expect(stored.mimetype).toBe('image/png');
      expect(view.path).toBe('./uploads/logos/new.png');
    });

    it('records a deeply nested menu image path', async () => {
      const ctx = setup();
      statSync.mockReturnValue({ size: 184320 });
      stubSharp(1200, 800);
      ctx.mediaRepository.create.mockImplementation(
        (data: Record<string, unknown>) => Promise.resolve(mediaDoc(data)),
      );

      await ctx.service.create(ownerId, {
        file: './uploads/menus/categories/items/0f9a.jpg',
      } as never);

      expect(ctx.mediaRepository.create).toHaveBeenCalledTimes(1);
    });

    it('rejects an extension the upload pipeline never writes rather than defaulting the mimetype', async () => {
      const ctx = setup();

      await expect(
        ctx.service.create(ownerId, {
          file: './uploads/media/payload.gif',
        } as never),
      ).rejects.toThrow('media.file_required');

      // Storing a .gif labelled image/jpeg would be a data-integrity lie, and
      // the old schema enum would accept it.
      expect(ctx.mediaRepository.create).not.toHaveBeenCalled();
      expect(statSync).not.toHaveBeenCalled();
    });

    it('answers 400, not 500, when the written file is gone before it is read', async () => {
      // The interceptor writes the file moments earlier, but it can vanish
      // before the handler derives metadata. A raw ENOENT would reach
      // AllExceptionsFilter and surface as an unhandled 500 with no i18n key.
      const ctx = setup();
      statSync.mockImplementation(() => {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      });

      await expect(
        ctx.service.create(ownerId, {
          file: './uploads/media/0f9a.jpg',
        } as never),
      ).rejects.toThrow(BadRequestException);

      expect(ctx.mediaRepository.create).not.toHaveBeenCalled();
    });

    it('answers 400 when the image reports no dimensions', async () => {
      // The row requires size/width/height positive, so a zero would fail the
      // database write and surface as an unhandled 500.
      const ctx = setup();
      statSync.mockReturnValue({ size: 0 });
      stubSharp(0, 0);

      await expect(
        ctx.service.create(ownerId, {
          file: './uploads/media/0f9a.jpg',
        } as never),
      ).rejects.toThrow('media.file_required');

      expect(ctx.mediaRepository.create).not.toHaveBeenCalled();
    });

    it('derives size, width and height from the written file, not from the body', async () => {
      const ctx = setup();
      statSync.mockReturnValue({ size: 184320 });
      const metadata = stubSharp(1200, 800);
      ctx.mediaRepository.create.mockImplementation(
        (data: Record<string, unknown>) => Promise.resolve(mediaDoc(data)),
      );

      const view = await ctx.service.create(ownerId, {
        file: './uploads/media/0f9a.jpg',
      } as never);

      // The interceptor only forwards a path, so every other field is derived.
      expect(metadata).toHaveBeenCalled();
      expect(view.size).toBe(184320);
      expect(view.width).toBe(1200);
      expect(view.height).toBe(800);
      expect(ctx.mediaRepository.create).toHaveBeenCalledTimes(1);
    });

    it('reads the dimensions of the STORED (resized) file, which is what the UI renders', async () => {
      const ctx = setup();
      statSync.mockReturnValue({ size: 1024 });
      stubSharp(1600, 900);
      ctx.mediaRepository.create.mockImplementation(
        (data: Record<string, unknown>) => Promise.resolve(mediaDoc(data)),
      );

      const view = await ctx.service.create(ownerId, {
        file: './uploads/media/a.png',
      } as never);

      expect(view.width).toBe(1600);
      expect(view.height).toBe(900);
    });

    it('takes the owner from the JWT payload, never from the request body', async () => {
      const ctx = setup();
      statSync.mockReturnValue({ size: 10 });
      stubSharp();
      ctx.mediaRepository.create.mockImplementation(
        (data: Record<string, unknown>) => Promise.resolve(mediaDoc(data)),
      );

      await ctx.service.create(ownerId, {
        file: './uploads/media/a.jpg',
        // A client-sent owner is not a DTO field (the global pipe 400s it), so
        // it can never reach the service; this asserts the source of truth.
        owner: otherOwnerId,
      } as never);

      const calls = ctx.mediaRepository.create.mock.calls as [
        Record<string, unknown>,
      ][];
      expect(calls[0][0].ownerId).toBe(ownerId);
    });

    it('projects the response with folder null and tags [] when unset', async () => {
      const ctx = setup();
      statSync.mockReturnValue({ size: 10 });
      stubSharp();
      ctx.mediaRepository.create.mockResolvedValue(
        mediaDoc({ folder: undefined, tags: undefined }),
      );

      const view = await ctx.service.create(ownerId, {
        file: './uploads/media/a.jpg',
      } as never);

      expect(view.folder).toBeNull();
      expect(view.tags).toEqual([]);
      expect('folder' in view).toBe(true);
      expect('tags' in view).toBe(true);
    });

    it('exposes no `url` field — the frontend builds it from `path`', async () => {
      const ctx = setup();
      statSync.mockReturnValue({ size: 10 });
      stubSharp();
      ctx.mediaRepository.create.mockResolvedValue(mediaDoc());

      const view = await ctx.service.create(ownerId, {
        file: './uploads/media/a.jpg',
      } as never);

      expect(view.path).toBe('./uploads/media/0f9a.jpg');
      expect('url' in view).toBe(false);
    });

    it('rejects a path inside the uploads root that this request did not upload', async () => {
      // Request-bound claim check: any authenticated user can name any path
      // under ./uploads, so when the interceptor ran (context active) the
      // path must be one it just wrote — otherwise one user could claim and
      // later delete another tenant's file.
      const ctx = setup();
      statSync.mockReturnValue({ size: 10 });
      stubSharp();

      const failure = UploadContext.run(new Set<string>(), () =>
        ctx.service.create(ownerId, {
          file: './uploads/media/0f9a.jpg',
        } as never),
      );

      await expect(failure).rejects.toThrow('media.file_required');
      expect(ctx.mediaRepository.create).not.toHaveBeenCalled();
      expect(statSync).not.toHaveBeenCalled();
    });

    it('rejects a JSON path claim when the interceptor ran without a multipart file part', async () => {
      // The interceptor now activates an EMPTY context for non-multipart
      // bodies; the service must refuse every `file` value in that context,
      // including a path that really exists under ./uploads and belongs to a
      // different tenant.
      const ctx = setup();
      statSync.mockReturnValue({ size: 10 });
      stubSharp();

      const failure = UploadContext.run(new Set<string>(), () =>
        ctx.service.create(ownerId, {
          file: './uploads/media/victim.jpg',
        } as never),
      );

      await expect(failure).rejects.toThrow(BadRequestException);
      await expect(failure).rejects.toThrow('media.file_required');
      expect(ctx.mediaRepository.create).not.toHaveBeenCalled();
      expect(statSync).not.toHaveBeenCalled();
      expect(sharpMock).not.toHaveBeenCalled();
    });

    it('accepts a path the current request just uploaded', async () => {
      const ctx = setup();
      statSync.mockReturnValue({ size: 10 });
      stubSharp();
      ctx.mediaRepository.create.mockImplementation(
        (data: Record<string, unknown>) => Promise.resolve(mediaDoc(data)),
      );

      const view = await UploadContext.run(
        new Set<string>([path.resolve('./uploads/media/a.jpg')]),
        () =>
          ctx.service.create(ownerId, {
            file: './uploads/media/a.jpg',
          } as never),
      );

      expect(view.path).toBe('./uploads/media/a.jpg');
      expect(ctx.mediaRepository.create).toHaveBeenCalledTimes(1);
    });

    it('returns the existing row instead of failing when the path is already recorded', async () => {
      // `path` is unique, so a retried upload races its own first insert.
      // Surfacing P2002 as a 500 would orphan the file; return the row.
      const ctx = setup();
      statSync.mockReturnValue({ size: 10 });
      stubSharp();
      const existing = mediaDoc();
      ctx.mediaRepository.create.mockRejectedValueOnce(
        Object.assign(new Error('Unique constraint'), {
          code: 'P2002',
          meta: { target: ['path'] },
        }),
      );
      ctx.mediaRepository.findByPath.mockResolvedValueOnce(existing);

      const view = await ctx.service.create(ownerId, {
        file: './uploads/media/0f9a.jpg',
      } as never);

      expect(view.id).toBe(existing.id);
      expect(ctx.mediaRepository.findByPath).toHaveBeenCalledWith(
        ownerId,
        './uploads/media/0f9a.jpg',
      );
    });

    it('rethrows a unique violation owned by nobody the caller can see', async () => {
      const ctx = setup();
      statSync.mockReturnValue({ size: 10 });
      stubSharp();
      ctx.mediaRepository.create.mockRejectedValueOnce(
        Object.assign(new Error('Unique constraint'), {
          code: 'P2002',
          meta: { target: ['path'] },
        }),
      );
      ctx.mediaRepository.findByPath.mockResolvedValueOnce(null);

      await expect(
        ctx.service.create(ownerId, {
          file: './uploads/media/0f9a.jpg',
        } as never),
      ).rejects.toThrow('Unique constraint');

      expect(ctx.mediaRepository.findByPath).toHaveBeenCalled();
    });
  });

  describe('list', () => {
    it("returns only the caller's own files and excludes another user's", async () => {
      const ctx = setup();
      ctx.mediaRepository.findByOwner.mockResolvedValue({
        items: [mediaDoc()],
        total: 1,
      });

      const result = await ctx.service.list(
        ownerId,
        plainToInstance(ListMediaQueryDto, {}),
      );

      // Ownership is enforced by the repository filter, so the projection here
      // can only echo back what that filter already narrowed.
      expect(result.items).toHaveLength(1);
      expect(result.items.every((m) => m.owner === ownerId)).toBe(true);
      expect(result.items.map((m) => m.owner)).not.toContain(otherOwnerId);
    });

    it('returns an empty list, never null, when the caller owns nothing', async () => {
      const ctx = setup();
      ctx.mediaRepository.findByOwner.mockResolvedValue({
        items: [],
        total: 0,
      });

      const result = await ctx.service.list(
        ownerId,
        plainToInstance(ListMediaQueryDto, {}),
      );

      expect(result.items).toEqual([]);
      expect(result.total).toBe(0);
    });

    it("reports the owner's total count rather than the page length", async () => {
      const ctx = setup();
      ctx.mediaRepository.findByOwner.mockResolvedValue({
        items: [mediaDoc(), mediaDoc()],
        total: 42,
      });

      const result = await ctx.service.list(
        ownerId,
        plainToInstance(ListMediaQueryDto, { page: '2', limit: '2' }),
      );

      expect(result.total).toBe(42);
      expect(result.items).toHaveLength(2);
    });

    it('scopes the lookup to the caller and never reads an owner from the query', async () => {
      const ctx = setup();
      ctx.mediaRepository.findByOwner.mockResolvedValue({
        items: [],
        total: 0,
      });

      await ctx.service.list(
        ownerId,
        plainToInstance(ListMediaQueryDto, { page: '1', limit: '20' }),
      );

      expect(ctx.mediaRepository.findByOwner).toHaveBeenCalledWith(ownerId, {
        skip: 0,
        limit: 20,
      });
    });
  });

  describe('remove', () => {
    it("answers 404 for another user's media — never 403 — and leaks nothing about it", async () => {
      const ctx = setup();
      ctx.mediaRepository.findById.mockResolvedValue(
        mediaDoc({ ownerId: otherOwnerId }),
      );

      const failure = ctx.service.remove(ownerId, randomUUID());
      const error = await failure.catch((e: unknown) => e);

      expect(error).toBeInstanceOf(NotFoundException);
      expect(error).not.toBeInstanceOf(ConflictException);
      // The response body is exactly the not-found i18n key: nothing about the
      // foreign record (its path, owner, filename) is echoed back.
      expect((error as NotFoundException).getResponse()).toEqual({
        message: 'media.media_not_found',
        error: 'Not Found',
        statusCode: 404,
      });
    });

    it('deletes nothing and touches no file when the media belongs to another user', async () => {
      const ctx = setup();
      ctx.mediaRepository.findById.mockResolvedValue(
        mediaDoc({ ownerId: otherOwnerId }),
      );

      const failure = ctx.service.remove(ownerId, randomUUID());

      await expect(failure).rejects.toThrow(NotFoundException);

      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
      expect(ctx.mediaRepository.deleteById).not.toHaveBeenCalled();
    });

    it('answers 404 for a malformed id without deleting anything', async () => {
      const ctx = setup();
      ctx.mediaRepository.findById.mockResolvedValue(null);

      const failure = ctx.service.remove(ownerId, 'not-a-uuid');

      await expect(failure).rejects.toThrow(NotFoundException);

      expect(ctx.mediaRepository.deleteById).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('resolves ownership by a database lookup, never by parsing the path', async () => {
      const ctx = setup();
      // A path belonging to another user is not an id: the service must not
      // treat it as one, and must not derive ownership from the string.
      ctx.mediaRepository.findById.mockResolvedValue(null);

      const failure = ctx.service.remove(
        ownerId,
        './uploads/media/other-users-file.jpg',
      );

      await expect(failure).rejects.toThrow(NotFoundException);

      // The lookup is by the raw param — no path parsing, no fs access.
      expect(ctx.mediaRepository.findById).toHaveBeenCalledWith(
        './uploads/media/other-users-file.jpg',
      );
      expect(statSync).not.toHaveBeenCalled();
      expect(sharpMock).not.toHaveBeenCalled();
    });

    it('honours a reference report with 409 and leaves the file on disk', async () => {
      // What this proves: when the repository REPORTS a reference, the service
      // refuses and deletes nothing. What it does not prove: that a reference
      // is ever detected — `findReferencingEntity` is mocked here, and legacy
      // path-only rows are not matched by the real probe.
      const ctx = setup();
      ctx.mediaRepository.findById.mockResolvedValue(mediaDoc());
      ctx.mediaRepository.findReferencingEntity.mockResolvedValue('Item');

      const failure = ctx.service.remove(ownerId, randomUUID());

      await expect(failure).rejects.toThrow(ConflictException);
      await expect(failure).rejects.toThrow('media.media_in_use');

      // The file is still on disk and the row is still there.
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
      expect(ctx.mediaRepository.deleteById).not.toHaveBeenCalled();
    });

    it('answers 409 and deletes nothing when another Media row claims the same file with a different path spelling', async () => {
      // Cross-tenant claim: the victim's row stores `uploads/media/x.jpg` and
      // the attacker's duplicate stores `./uploads/media/x.jpg`. A reference
      // probe on the attacker's id alone sees nothing, but the duplicate row
      // must still block the delete so the shared bytes survive.
      const ctx = setup();
      const doc = mediaDoc({ path: './uploads/media/victim.jpg' });
      ctx.mediaRepository.findById.mockResolvedValue(doc);
      ctx.mediaRepository.findReferencingEntity.mockResolvedValue(null);
      ctx.mediaRepository.isPathClaimedByOtherRow.mockResolvedValue(true);

      const failure = ctx.service.remove(ownerId, doc.id);
      const error = await failure.catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).getResponse()).toMatchObject({
        message: 'media.media_in_use',
        statusCode: 409,
      });
      expect(ctx.mediaRepository.isPathClaimedByOtherRow).toHaveBeenCalledWith(
        './uploads/media/victim.jpg',
        [doc.id],
      );
      expect(ctx.mediaRepository.deleteById).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('checks ownership before references, so a foreign id can never leak as 409', async () => {
      const ctx = setup();
      ctx.mediaRepository.findById.mockResolvedValue(
        mediaDoc({ ownerId: otherOwnerId }),
      );
      ctx.mediaRepository.findReferencingEntity.mockResolvedValue('Item');

      const failure = ctx.service.remove(ownerId, randomUUID());
      const error = await failure.catch((e: unknown) => e);

      expect(error).toBeInstanceOf(NotFoundException);
      // If the reference check ran first, a foreign id would answer 409 where a
      // nonexistent id answers 404 — exactly the existence leak.
      expect(ctx.mediaRepository.findReferencingEntity).not.toHaveBeenCalled();
      expect(
        ctx.mediaRepository.isPathClaimedByOtherRow,
      ).not.toHaveBeenCalled();
    });

    it('deletes the row before the file, so a crash leaves an orphan file not a dangling reference', async () => {
      const ctx = setup();
      const doc = mediaDoc();
      ctx.mediaRepository.findById.mockResolvedValue(doc);
      ctx.mediaRepository.findReferencingEntity.mockResolvedValue(null);

      await ctx.service.remove(ownerId, doc.id);

      const rowOrder =
        ctx.mediaRepository.deleteById.mock.invocationCallOrder[0];
      const fileOrder = ctx.fileService.deleteFile.mock.invocationCallOrder[0];
      expect(rowOrder).toBeLessThan(fileOrder);
    });

    it('still removes the row when the file is already gone from disk', async () => {
      // The row is the source of truth: a missing file is a silent no-op in
      // FileService, so the delete must not fail or leak a 500.
      const ctx = setup();
      const doc = mediaDoc();
      ctx.mediaRepository.findById.mockResolvedValue(doc);
      ctx.mediaRepository.findReferencingEntity.mockResolvedValue(null);
      const gone = Object.assign(new Error('gone'), { code: 'ENOENT' });
      ctx.fileService.deleteFile.mockRejectedValueOnce(gone);

      const data = await ctx.service.remove(ownerId, doc.id);

      expect(data).toBe(doc.id);
      expect(ctx.mediaRepository.deleteById).toHaveBeenCalledWith(doc.id);
    });

    it('returns the deleted id, not the full record', async () => {
      const ctx = setup();
      const doc = mediaDoc();
      ctx.mediaRepository.findById.mockResolvedValue(doc);
      ctx.mediaRepository.findReferencingEntity.mockResolvedValue(null);

      const data = await ctx.service.remove(ownerId, doc.id);

      expect(data).toBe(doc.id);
    });

    it('deletes the file and the row of an unreferenced, owned media', async () => {
      const ctx = setup();
      const doc = mediaDoc();
      ctx.mediaRepository.findById.mockResolvedValue(doc);
      ctx.mediaRepository.findReferencingEntity.mockResolvedValue(null);

      await ctx.service.remove(ownerId, doc.id);

      expect(ctx.fileService.deleteFile).toHaveBeenCalledWith(doc.path);
      expect(ctx.mediaRepository.deleteById).toHaveBeenCalledWith(doc.id);
    });
  });

  describe('removeMany', () => {
    it('deletes every owned, unreferenced file and reports the unique count', async () => {
      const ctx = setup();
      const first = mediaDoc();
      const second = mediaDoc({ path: './uploads/media/second.png' });
      ctx.mediaRepository.findByIds.mockResolvedValue([first, second]);
      ctx.mediaRepository.findReferencingIds.mockResolvedValue(new Set());
      ctx.mediaRepository.deleteManyByIds.mockResolvedValue(2);

      await expect(
        ctx.service.removeMany(ownerId, [first.id, second.id]),
      ).resolves.toEqual({ deleted: 2 });

      expect(ctx.mediaRepository.findByIds).toHaveBeenCalledWith(ownerId, [
        first.id,
        second.id,
      ]);
      expect(ctx.mediaRepository.findReferencingIds).toHaveBeenCalledWith([
        first.id,
        second.id,
      ]);
      expect(ctx.mediaRepository.deleteManyByIds).toHaveBeenCalledWith(
        ownerId,
        [first.id, second.id],
      );
      expect(ctx.fileService.deleteFile).toHaveBeenCalledWith(first.path);
      expect(ctx.fileService.deleteFile).toHaveBeenCalledWith(second.path);
    });

    it('collapses duplicates on the normalized UUID before checking or deleting', async () => {
      const ctx = setup();
      const row = mediaDoc();
      ctx.mediaRepository.findByIds.mockResolvedValue([row]);
      ctx.mediaRepository.findReferencingIds.mockResolvedValue(new Set());
      ctx.mediaRepository.deleteManyByIds.mockResolvedValue(1);

      // The same id twice — once upper-case — is still one file.
      await expect(
        ctx.service.removeMany(ownerId, [row.id, row.id.toUpperCase()]),
      ).resolves.toEqual({ deleted: 1 });

      expect(ctx.mediaRepository.findByIds).toHaveBeenCalledWith(ownerId, [
        row.id,
      ]);
      expect(ctx.mediaRepository.findReferencingIds).toHaveBeenCalledWith([
        row.id,
      ]);
      expect(ctx.mediaRepository.deleteManyByIds).toHaveBeenCalledWith(
        ownerId,
        [row.id],
      );
      expect(ctx.fileService.deleteFile).toHaveBeenCalledTimes(1);
    });

    it('answers 404 and deletes nothing when any id is missing', async () => {
      const ctx = setup();
      const present = mediaDoc();
      const absentId = randomUUID();
      // Only one of the two requested rows exists for this owner.
      ctx.mediaRepository.findByIds.mockResolvedValue([present]);

      const failure = ctx.service.removeMany(ownerId, [present.id, absentId]);

      await expect(failure).rejects.toThrow(NotFoundException);
      await expect(failure).rejects.toThrow('media.media_not_found');
      // Nothing is written, and the reference probe is never reached.
      expect(ctx.mediaRepository.findReferencingIds).not.toHaveBeenCalled();
      expect(ctx.mediaRepository.deleteManyByIds).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('answers 404 for a foreign id — never 403 — even when the batch also contains an in-use file', async () => {
      const ctx = setup();
      const ownedId = randomUUID();
      const foreignId = randomUUID();
      // The owner-scoped query cannot see another tenant's row, exactly like a
      // missing id; a reference on it must never surface as 409 first.
      ctx.mediaRepository.findByIds.mockResolvedValue([
        mediaDoc({ id: ownedId }),
      ]);
      ctx.mediaRepository.findReferencingIds.mockResolvedValue(
        new Set([foreignId]),
      );

      const failure = ctx.service.removeMany(ownerId, [ownedId, foreignId]);
      const error = await failure.catch((e: unknown) => e);

      expect(error).toBeInstanceOf(NotFoundException);
      expect(error).not.toBeInstanceOf(ConflictException);
      expect((error as NotFoundException).getResponse()).toEqual({
        message: 'media.media_not_found',
        error: 'Not Found',
        statusCode: 404,
      });
      // Precedence is batch-wide: existence is settled before references.
      expect(ctx.mediaRepository.findReferencingIds).not.toHaveBeenCalled();
      expect(ctx.mediaRepository.deleteManyByIds).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('answers 404 for a malformed id without probing or deleting anything', async () => {
      const ctx = setup();

      const failure = ctx.service.removeMany(ownerId, [
        randomUUID(),
        'not-a-uuid',
      ]);

      await expect(failure).rejects.toThrow('media.media_not_found');
      expect(ctx.mediaRepository.findByIds).not.toHaveBeenCalled();
      expect(ctx.mediaRepository.findReferencingIds).not.toHaveBeenCalled();
      expect(ctx.mediaRepository.deleteManyByIds).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('answers 409 and removes no rows or files when any id is still referenced', async () => {
      const ctx = setup();
      const first = mediaDoc();
      const second = mediaDoc({ path: './uploads/media/second.png' });
      ctx.mediaRepository.findByIds.mockResolvedValue([first, second]);
      ctx.mediaRepository.findReferencingIds.mockResolvedValue(
        new Set([second.id]),
      );

      const failure = ctx.service.removeMany(ownerId, [first.id, second.id]);

      await expect(failure).rejects.toThrow(ConflictException);
      await expect(failure).rejects.toThrow('media.media_in_use');
      // All-or-nothing: the unreferenced file is NOT deleted either.
      expect(ctx.mediaRepository.deleteManyByIds).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('answers 409 for the whole batch when a row path is claimed by another tenant', async () => {
      const ctx = setup();
      const row = mediaDoc({ path: './uploads/media/victim.jpg' });
      ctx.mediaRepository.findByIds.mockResolvedValue([row]);
      ctx.mediaRepository.findReferencingIds.mockResolvedValue(new Set());
      ctx.mediaRepository.isPathClaimedByOtherRow.mockResolvedValue(true);

      const failure = ctx.service.removeMany(ownerId, [row.id]);

      await expect(failure).rejects.toThrow(ConflictException);
      await expect(failure).rejects.toThrow('media.media_in_use');
      expect(ctx.mediaRepository.isPathClaimedByOtherRow).toHaveBeenCalledWith(
        './uploads/media/victim.jpg',
        [row.id],
      );
      expect(ctx.mediaRepository.deleteManyByIds).not.toHaveBeenCalled();
      expect(ctx.fileService.deleteFile).not.toHaveBeenCalled();
    });

    it('deletes the rows before touching any file, so a crash leaves orphan files not dangling references', async () => {
      const ctx = setup();
      const row = mediaDoc();
      ctx.mediaRepository.findByIds.mockResolvedValue([row]);
      ctx.mediaRepository.findReferencingIds.mockResolvedValue(new Set());
      ctx.mediaRepository.deleteManyByIds.mockResolvedValue(1);

      await ctx.service.removeMany(ownerId, [row.id]);

      const rowOrder =
        ctx.mediaRepository.deleteManyByIds.mock.invocationCallOrder[0];
      const fileOrder = ctx.fileService.deleteFile.mock.invocationCallOrder[0];
      expect(rowOrder).toBeLessThan(fileOrder);
    });

    it('still resolves and deletes the remaining files when one disk delete fails', async () => {
      const ctx = setup();
      const first = mediaDoc();
      const second = mediaDoc({ path: './uploads/media/second.png' });
      ctx.mediaRepository.findByIds.mockResolvedValue([first, second]);
      ctx.mediaRepository.findReferencingIds.mockResolvedValue(new Set());
      ctx.mediaRepository.deleteManyByIds.mockResolvedValue(2);
      const gone = Object.assign(new Error('gone'), { code: 'ENOENT' });
      ctx.fileService.deleteFile
        .mockRejectedValueOnce(gone)
        .mockResolvedValueOnce(undefined);
      const consoleError = jest
        .spyOn(console, 'error')
        .mockImplementation(() => {});

      try {
        // The row is the source of truth; a disk failure is logged, never thrown.
        await expect(
          ctx.service.removeMany(ownerId, [first.id, second.id]),
        ).resolves.toEqual({ deleted: 2 });
        expect(ctx.fileService.deleteFile).toHaveBeenCalledTimes(2);
        expect(consoleError).toHaveBeenCalled();
      } finally {
        consoleError.mockRestore();
      }
    });
  });

  describe('getOne', () => {
    it('returns one owned file as a view', async () => {
      const ctx = setup();
      const doc = mediaDoc();
      ctx.mediaRepository.findById.mockResolvedValue(doc);

      const view = await ctx.service.getOne(ownerId, doc.id);

      expect(view.id).toBe(doc.id);
      expect(view.path).toBe(doc.path);
    });

    it('answers 404 for another owner, never 403', async () => {
      const ctx = setup();
      ctx.mediaRepository.findById.mockResolvedValue(
        mediaDoc({ ownerId: otherOwnerId }),
      );

      const failure = ctx.service.getOne(ownerId, randomUUID());

      await expect(failure).rejects.toThrow(NotFoundException);
      await expect(failure).rejects.toThrow('media.media_not_found');
    });
  });

  describe('stats', () => {
    it('reports the repository aggregate plus the plan storage ceiling', async () => {
      const restore = withEnv('999');
      try {
        const resolvePlan = jest
          .fn()
          .mockResolvedValue({ limits: { storageBytes: 5_000 } });
        const ctx = setup({ resolvePlan });
        ctx.mediaRepository.statsByOwner.mockResolvedValue({
          count: 3,
          bytes: 999,
        });

        await expect(ctx.service.stats(ownerId)).resolves.toEqual({
          count: 3,
          bytes: 999,
          limitBytes: 5_000,
        });
        expect(ctx.mediaRepository.statsByOwner).toHaveBeenCalledWith(ownerId);
        // The plan wins over the env ceiling, exactly like assertStorageQuota.
        expect(resolvePlan).toHaveBeenCalledWith(ownerId);
      } finally {
        restore();
      }
    });

    it('falls back to MEDIA_MAX_BYTES_PER_OWNER when the plan has no storage ceiling', async () => {
      const restore = withEnv('4096');
      try {
        const resolvePlan = jest
          .fn()
          .mockResolvedValue({ limits: { storageBytes: null } });
        const ctx = setup({ resolvePlan });
        ctx.mediaRepository.statsByOwner.mockResolvedValue({
          count: 1,
          bytes: 100,
        });

        await expect(ctx.service.stats(ownerId)).resolves.toEqual({
          count: 1,
          bytes: 100,
          limitBytes: 4096,
        });
      } finally {
        restore();
      }
    });

    it('treats an undefined plan ceiling as unlimited, falling back to the env', async () => {
      const restore = withEnv('2048');
      try {
        // `PlanLimitsResponse.storageBytes` is nullable, but a manual or partial
        // plan object must not slip a `!limit` shortcut past the check.
        const resolvePlan = jest.fn().mockResolvedValue({ limits: {} });
        const ctx = setup({ resolvePlan });
        ctx.mediaRepository.statsByOwner.mockResolvedValue({
          count: 0,
          bytes: 0,
        });

        await expect(ctx.service.stats(ownerId)).resolves.toEqual({
          count: 0,
          bytes: 0,
          limitBytes: 2048,
        });
      } finally {
        restore();
      }
    });

    it('returns a plan zero as zero, never replacing it with the env ceiling', async () => {
      const restore = withEnv('8192');
      try {
        // 0 = the plan does not include storage (رایگان). It is a real answer,
        // not "unlimited", so the env fallback must not run.
        const resolvePlan = jest
          .fn()
          .mockResolvedValue({ limits: { storageBytes: 0 } });
        const ctx = setup({ resolvePlan });
        ctx.mediaRepository.statsByOwner.mockResolvedValue({
          count: 2,
          bytes: 50,
        });

        await expect(ctx.service.stats(ownerId)).resolves.toEqual({
          count: 2,
          bytes: 50,
          limitBytes: 0,
        });
      } finally {
        restore();
      }
    });

    it('returns null when the plan is unlimited and the env ceiling is empty', async () => {
      const restore = withEnv(undefined);
      try {
        const resolvePlan = jest
          .fn()
          .mockResolvedValue({ limits: { storageBytes: null } });
        const ctx = setup({ resolvePlan });
        ctx.mediaRepository.statsByOwner.mockResolvedValue({
          count: 4,
          bytes: 400,
        });

        await expect(ctx.service.stats(ownerId)).resolves.toEqual({
          count: 4,
          bytes: 400,
          limitBytes: null,
        });
      } finally {
        restore();
      }
    });

    it('ignores a non-numeric env ceiling', async () => {
      const restore = withEnv('not-a-number');
      try {
        const ctx = setup();
        ctx.mediaRepository.statsByOwner.mockResolvedValue({
          count: 0,
          bytes: 0,
        });

        await expect(ctx.service.stats(ownerId)).resolves.toEqual({
          count: 0,
          bytes: 0,
          limitBytes: null,
        });
      } finally {
        restore();
      }
    });

    it('uses only the env ceiling when no PlanLimitsService was injected', async () => {
      const restore = withEnv('1234');
      try {
        const ctx = setup();
        ctx.mediaRepository.statsByOwner.mockResolvedValue({
          count: 3,
          bytes: 999,
        });

        await expect(ctx.service.stats(ownerId)).resolves.toEqual({
          count: 3,
          bytes: 999,
          limitBytes: 1234,
        });
        expect(ctx.mediaRepository.statsByOwner).toHaveBeenCalledWith(ownerId);
      } finally {
        restore();
      }
    });

    it('reports the repository aggregate with a null ceiling when neither source is set', async () => {
      const restore = withEnv(undefined);
      try {
        const ctx = setup();
        ctx.mediaRepository.statsByOwner.mockResolvedValue({
          count: 3,
          bytes: 999,
        });

        await expect(ctx.service.stats(ownerId)).resolves.toEqual({
          count: 3,
          bytes: 999,
          limitBytes: null,
        });
        expect(ctx.mediaRepository.statsByOwner).toHaveBeenCalledWith(ownerId);
      } finally {
        restore();
      }
    });
  });

  describe('update', () => {
    it('patches folder and tags of one owned file', async () => {
      const ctx = setup();
      const doc = mediaDoc();
      ctx.mediaRepository.findById.mockResolvedValue(doc);
      ctx.mediaRepository.updateById.mockResolvedValue(
        mediaDoc({ folder: 'hero', tags: ['a'] }),
      );

      const view = await ctx.service.update(ownerId, {
        id: doc.id,
        folder: 'hero',
        tags: ['a'],
      });

      expect(ctx.mediaRepository.updateById).toHaveBeenCalledWith(doc.id, {
        folder: 'hero',
        tags: ['a'],
      });
      expect(view.folder).toBe('hero');
      expect(view.tags).toEqual(['a']);
    });

    it('answers 404 for a foreign row and writes nothing', async () => {
      const ctx = setup();
      ctx.mediaRepository.findById.mockResolvedValue(
        mediaDoc({ ownerId: otherOwnerId }),
      );

      const failure = ctx.service.update(ownerId, {
        id: randomUUID(),
        folder: 'x',
      });

      await expect(failure).rejects.toThrow('media.media_not_found');
      expect(ctx.mediaRepository.updateById).not.toHaveBeenCalled();
    });
  });

  describe('storage quota', () => {
    it('denies an upload that would pass MEDIA_MAX_BYTES_PER_OWNER', async () => {
      const prev = process.env.MEDIA_MAX_BYTES_PER_OWNER;
      process.env.MEDIA_MAX_BYTES_PER_OWNER = String(1000);
      try {
        const ctx = setup();
        statSync.mockReturnValue({ size: 600 });
        stubSharp(800, 800);
        ctx.mediaRepository.statsByOwner.mockResolvedValue({
          count: 1,
          bytes: 500,
        });

        const failure = ctx.service.create(ownerId, {
          file: './uploads/media/a.jpg',
        } as never);

        await expect(failure).rejects.toThrow('media.storage_quota_exceeded');
        expect(ctx.mediaRepository.create).not.toHaveBeenCalled();
      } finally {
        if (prev === undefined) delete process.env.MEDIA_MAX_BYTES_PER_OWNER;
        else process.env.MEDIA_MAX_BYTES_PER_OWNER = prev;
      }
    });
  });
});
