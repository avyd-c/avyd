import {
  BadRequestException,
  InternalServerErrorException,
} from '@nestjs/common';
import { MultipartFile } from '@fastify/multipart';
import { randomUUID } from 'crypto';
import * as fsp from 'fs/promises';
import sharp from 'sharp';
import { UploadService } from './upload.service';
import { addVariantSuffix } from './image-variants';

function partOf(
  buffer: Buffer,
  mimetype = 'image/png',
  filename = 'a.png',
): MultipartFile {
  return {
    mimetype,
    filename,
    file: { truncated: false },
    toBuffer: () => Promise.resolve(buffer),
  } as unknown as MultipartFile;
}

describe('UploadService (menu images)', () => {
  const service = new UploadService();

  it('accepts and optimizes a valid image', async () => {
    const raw = await sharp({
      create: {
        width: 800,
        height: 600,
        channels: 3,
        background: { r: 255, g: 0, b: 0 },
      },
    })
      .png()
      .toBuffer();

    const out = await service.uploadSingle(
      partOf(raw),
      './uploads/test-tmp-upload',
    );
    expect(out.path).toContain('uploads/test-tmp-upload');
    expect(out.mimetype).toBe('image/png');
    expect(out.width).toBeLessThanOrEqual(1600);
  }, 30000);

  it('downscales images larger than 1600px', async () => {
    const raw = await sharp({
      create: {
        width: 3000,
        height: 2000,
        channels: 3,
        background: { r: 0, g: 255, b: 0 },
      },
    })
      .jpeg()
      .toBuffer();

    const out = await service.uploadSingle(
      partOf(raw, 'image/jpeg', 'big.jpg'),
      './uploads/test-tmp-upload',
    );
    expect(Math.max(out.width ?? 0, out.height ?? 0)).toBeLessThanOrEqual(1600);
  }, 30000);

  it('rejects disallowed mime types', async () => {
    await expect(
      service.uploadSingle(
        partOf(Buffer.from('x'), 'image/gif', 'a.gif'),
        './uploads/test-tmp-upload',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects tiny images', async () => {
    const raw = await sharp({
      create: {
        width: 10,
        height: 10,
        channels: 3,
        background: { r: 0, g: 0, b: 255 },
      },
    })
      .png()
      .toBuffer();

    await expect(
      service.uploadSingle(partOf(raw), './uploads/test-tmp-upload'),
    ).rejects.toBeInstanceOf(BadRequestException);
  }, 30000);

  it('rejects oversized buffers', async () => {
    const big = Buffer.alloc(6 * 1024 * 1024, 1);
    await expect(
      service.uploadSingle(partOf(big), './uploads/test-tmp-upload'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('surfaces a disk write failure as an API error instead of a false success', async () => {
    const raw = await sharp({
      create: {
        width: 800,
        height: 600,
        channels: 3,
        background: { r: 0, g: 0, b: 255 },
      },
    })
      .png()
      .toBuffer();
    // An existing *file* as the upload directory: mkdir recursive cannot turn
    // a file into a directory (ENOTDIR), so the write genuinely fails.
    const blocker = `./uploads/test-tmp-upload-blocker-${randomUUID()}.tmp`;
    await fsp.writeFile(blocker, 'block');
    try {
      await expect(
        service.uploadSingle(partOf(raw), blocker),
      ).rejects.toBeInstanceOf(InternalServerErrorException);
    } finally {
      await fsp.unlink(blocker).catch(() => undefined);
    }
  });
});

describe('UploadService (image variants)', () => {
  const png = (width = 1200, height = 900) =>
    sharp({
      create: {
        width,
        height,
        channels: 3,
        background: { r: 10, g: 20, b: 30 },
      },
    })
      .png()
      .toBuffer();

  it('writes thumb and medium siblings next to the original', async () => {
    const keys: string[] = [];
    const storage = {
      save: (key: string) => {
        keys.push(key);
        return Promise.resolve(`uploads/${key}`);
      },
      delete: () => Promise.resolve(),
    };
    const svc = new UploadService(storage as never);

    await svc.uploadSingle(partOf(await png()), './uploads/media');

    expect(keys).toHaveLength(3);
    const [original, thumb, medium] = keys;
    expect(thumb).toBe(addVariantSuffix(original, 'thumb'));
    expect(medium).toBe(addVariantSuffix(original, 'medium'));
    expect(thumb).toMatch(/\.thumb\.png$/);
    expect(medium).toMatch(/\.medium\.png$/);
  }, 30000);

  it('writes a smaller thumb and medium on disk (real storage)', async () => {
    const svc = new UploadService();

    const out = await svc.uploadSingle(
      partOf(await png(1200, 900)),
      './uploads/test-tmp-upload',
    );

    const thumbPath = addVariantSuffix(out.path, 'thumb');
    const mediumPath = addVariantSuffix(out.path, 'medium');
    try {
      const original = await sharp(out.path).metadata();
      const thumb = await sharp(thumbPath).metadata();
      const medium = await sharp(mediumPath).metadata();

      expect(Math.max(thumb.width ?? 0, thumb.height ?? 0)).toBeLessThanOrEqual(
        320,
      );
      expect(
        Math.max(medium.width ?? 0, medium.height ?? 0),
      ).toBeLessThanOrEqual(800);
      expect(original.width).toBe(1200);

      const size = (p: string) => fsp.stat(p).then((s) => s.size);
      expect(await size(thumbPath)).toBeLessThan(await size(out.path));
    } finally {
      await Promise.all(
        [out.path, thumbPath, mediumPath].map((p) =>
          fsp.unlink(p).catch(() => undefined),
        ),
      );
    }
  }, 30000);

  it('keeps the original when a derivative write fails (fail-open)', async () => {
    const save = jest.fn((key: string) =>
      key.includes('.thumb') || key.includes('.medium')
        ? Promise.reject(new Error('disk full'))
        : Promise.resolve(`uploads/${key}`),
    );
    const svc = new UploadService({
      save,
      delete: () => Promise.resolve(),
    } as never);

    const out = await svc.uploadSingle(partOf(await png()), './uploads/media');

    expect(out.path).toMatch(/^uploads\/media\/.+\.png$/);
    expect(save).toHaveBeenCalledTimes(3);
  }, 30000);
});
