import { BadRequestException, ConflictException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { from, firstValueFrom } from 'rxjs';
import { UploadFormInterceptor } from '../upload/interceptors/upload-form.interceptor';
import { MediaService } from './services/media.service';

/**
 * Request-level regression for issue #1. Composes the REAL interceptor with
 * the REAL service — only external collaborators are doubled — so the chain
 * JSON body -> UploadContext -> claim check -> error key is exercised, not
 * just each half in isolation. A live HTTP stack is not required.
 */
describe('media path claim (request-level)', () => {
  const victimPath = './uploads/media/victim.jpg';

  function setup() {
    const repo = {
      create: jest.fn(),
      findById: jest.fn(),
      findByPath: jest.fn(),
      findByOwner: jest.fn(),
      findByIds: jest.fn(),
      findReferencingEntity: jest.fn().mockResolvedValue(null),
      findReferencingIds: jest.fn().mockResolvedValue(new Set<string>()),
      isPathClaimedByOtherRow: jest.fn().mockResolvedValue(false),
      deleteById: jest.fn(),
      deleteManyByIds: jest.fn(),
      statsByOwner: jest.fn().mockResolvedValue({ count: 0, bytes: 0 }),
      updateById: jest.fn(),
    };
    const files = { deleteFile: jest.fn().mockResolvedValue(undefined) };
    const service = new MediaService(repo as never, files as never);
    const interceptor = new UploadFormInterceptor(
      { uploadSingle: jest.fn() } as never,
      files as never,
      { get: jest.fn(() => './uploads/media') } as never,
    );
    return { repo, files, service, interceptor };
  }

  function jsonContext(body: unknown) {
    const req = { body, parts: () => [], isMultipart: () => false };
    return {
      switchToHttp: () => ({ getRequest: () => req }),
      getHandler: () => ({}),
    };
  }

  it('answers 400 media.file_required for a JSON body claiming a foreign path', async () => {
    const ctx = setup();
    const context = jsonContext({ file: victimPath });
    const next = {
      // The handler is what the route does: forward the body to create().
      handle: () =>
        from(
          ctx.service.create(randomUUID(), {
            file: victimPath,
          } as never),
        ),
    };

    const outcome = firstValueFrom(
      await ctx.interceptor.intercept(context as never, next as never),
    );

    await expect(outcome).rejects.toThrow(BadRequestException);
    await expect(outcome).rejects.toThrow('media.file_required');
    expect(ctx.repo.create).not.toHaveBeenCalled();
    expect(ctx.files.deleteFile).not.toHaveBeenCalled();
  });

  it('answers 409 and keeps the shared file when deleting a duplicate-spelling row', async () => {
    const ctx = setup();
    const ownerId = randomUUID();
    const claimedId = randomUUID();
    ctx.repo.findById.mockResolvedValue({
      id: claimedId,
      ownerId,
      path: victimPath,
    });
    // A second Media row uses `uploads/media/victim.jpg` for the same bytes.
    ctx.repo.isPathClaimedByOtherRow.mockResolvedValue(true);

    const failure = ctx.service.remove(ownerId, claimedId);

    await expect(failure).rejects.toThrow(ConflictException);
    await expect(failure).rejects.toThrow('media.media_in_use');
    expect(ctx.repo.deleteById).not.toHaveBeenCalled();
    expect(ctx.files.deleteFile).not.toHaveBeenCalled();
  });
});
