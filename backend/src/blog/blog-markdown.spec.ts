import { randomUUID } from 'crypto';
import {
  extractBlogMediaAssetIds,
  validateBlogMarkdown,
} from './blog-markdown';

describe('validateBlogMarkdown', () => {
  it('rejects a script tag anywhere in the body', () => {
    expect(
      validateBlogMarkdown('Hello <script>alert(1)</script> world'),
    ).not.toBeNull();
  });

  it('rejects an HTML comment', () => {
    expect(validateBlogMarkdown('text <!-- hidden --> more')).not.toBeNull();
  });

  it('rejects a javascript: link target', () => {
    expect(validateBlogMarkdown('[click](javascript:alert(1))')).not.toBeNull();
  });

  it('rejects an external http image', () => {
    expect(
      validateBlogMarkdown('![photo](http://evil.example/a.png)'),
    ).not.toBeNull();
  });

  it('rejects a protocol-relative link target', () => {
    expect(validateBlogMarkdown('[click](//evil.example/x)')).not.toBeNull();
  });

  it('rejects a data: link target', () => {
    expect(
      validateBlogMarkdown('[x](data:text/html;base64,AAAA)'),
    ).not.toBeNull();
  });

  it('accepts internal and https links', () => {
    const body = [
      '[internal](/blog/other-post)',
      '[external](https://example.com/page)',
      'plain text with a < b comparison and 3 < 4',
    ].join('\n');
    expect(validateBlogMarkdown(body)).toBeNull();
  });

  it('accepts a /blog-media/<uuid> image', () => {
    const id = randomUUID();
    expect(validateBlogMarkdown(`![cover](/blog-media/${id})`)).toBeNull();
  });

  it('rejects a /blog-media/ image whose id is not a uuid', () => {
    expect(
      validateBlogMarkdown('![cover](/blog-media/not-an-id)'),
    ).not.toBeNull();
  });
});

describe('extractBlogMediaAssetIds', () => {
  it('extracts unique asset ids referenced in the body', () => {
    const first = randomUUID();
    const second = randomUUID();
    const body = [
      `![a](/blog-media/${first})`,
      `text ![b](/blog-media/${second}) again ![a](/blog-media/${first})`,
    ].join('\n');

    expect(extractBlogMediaAssetIds(body)).toEqual([first, second]);
  });

  it('returns an empty list when the body references no media', () => {
    expect(extractBlogMediaAssetIds('no images here')).toEqual([]);
  });
});
