import { addVariantSuffix, IMAGE_VARIANTS } from './image-variants';

/**
 * The suffix contract is the wire contract: the frontend builds the same URL
 * from a stored path (`frontend/src/libs/menu-image.ts`). These cases are the
 * ones that would silently break an image URL if the guard changed.
 */
describe('addVariantSuffix', () => {
  it('inserts the suffix before the extension', () => {
    expect(addVariantSuffix('uploads/media/a.png', 'thumb')).toBe(
      'uploads/media/a.thumb.png',
    );
    expect(addVariantSuffix('./uploads/media/a.webp', 'medium')).toBe(
      './uploads/media/a.medium.webp',
    );
  });

  it('keeps the S3 key shape', () => {
    expect(addVariantSuffix('media/abc.jpg', 'thumb')).toBe(
      'media/abc.thumb.jpg',
    );
  });

  it('appends when the file has no extension', () => {
    expect(addVariantSuffix('uploads/media/a', 'thumb')).toBe(
      'uploads/media/a.thumb',
    );
  });

  it('ignores a dot in a directory name', () => {
    expect(addVariantSuffix('uploads/v1.2/a', 'medium')).toBe(
      'uploads/v1.2/a.medium',
    );
  });

  it('handles Windows separators and a bare filename', () => {
    expect(addVariantSuffix('uploads\\media\\a.png', 'thumb')).toBe(
      'uploads\\media\\a.thumb.png',
    );
    expect(addVariantSuffix('a.png', 'medium')).toBe('a.medium.png');
  });

  it('publishes exactly the two variants the pipeline writes', () => {
    expect(IMAGE_VARIANTS.map((v) => v.suffix)).toEqual(['thumb', 'medium']);
    expect(IMAGE_VARIANTS.map((v) => v.max)).toEqual([320, 800]);
  });
});
