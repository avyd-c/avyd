import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import sharp from 'sharp';
import { BlogMediaService } from './blog-media.service';

/** A 1x1 transparent GIF: valid bytes, wrong sniffed format for a PNG claim. */
const GIF_1X1 = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64',
);

describe('BlogMediaService', () => {
  let dir: string;
  let png: Buffer;
  const originalDir = process.env.BLOG_ASSET_DIR;

  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'avyd-blog-media-'));
    process.env.BLOG_ASSET_DIR = dir;
    png = await sharp({
      create: {
        width: 4,
        height: 3,
        channels: 3,
        background: { r: 200, g: 10, b: 10 },
      },
    })
      .png()
      .toBuffer();
  });

  afterAll(async () => {
    if (originalDir === undefined) delete process.env.BLOG_ASSET_DIR;
    else process.env.BLOG_ASSET_DIR = originalDir;
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('re-encodes a valid PNG to webp bytes and stores them flat', async () => {
    const service = new BlogMediaService();

    const stored = await service.processAndStore(png, 'image/png');

    expect(stored.mime).toBe('image/webp');
    expect(stored.objectKey).toBe(`${stored.assetId}.webp`);
    expect(stored.width).toBe(4);
    expect(stored.height).toBe(3);

    const bytes = await service.read(stored.objectKey);
    // RIFF....WEBP magic of the re-encoded file.
    expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF');
    expect(bytes.subarray(8, 12).toString('latin1')).toBe('WEBP');
  });

  it('rejects a declared mimetype outside the allow-list with 415', async () => {
    const service = new BlogMediaService();

    await expect(
      service.processAndStore(png, 'image/gif'),
    ).rejects.toMatchObject({ status: 415 });
  });

  it('rejects a buffer sniffed as gif even when declared png (415)', async () => {
    const service = new BlogMediaService();

    await expect(
      service.processAndStore(GIF_1X1, 'image/png'),
    ).rejects.toMatchObject({ status: 415 });
  });

  it('rejects undecodable bytes with 400', async () => {
    const service = new BlogMediaService();

    await expect(
      service.processAndStore(Buffer.from('not an image'), 'image/png'),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('rejects an oversized upload with 413 before decoding', async () => {
    const service = new BlogMediaService();
    const oversized = Buffer.alloc(5 * 1024 * 1024 + 1, 1);

    await expect(
      service.processAndStore(oversized, 'image/png'),
    ).rejects.toMatchObject({ status: 413 });
  });

  it('never lets an objectKey traverse out of the asset directory', async () => {
    const service = new BlogMediaService();
    const stored = await service.processAndStore(png, 'image/png');

    const bytes = await service.read(`../${stored.objectKey}`);

    expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF');
  });
});
