import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { randomUUID } from 'crypto';
import { PageQueryDto } from './page-query.dto';
import { PublicSitemapQueryDto } from './public-sitemap-query.dto';
import { CreateArticleDto } from './create-article.dto';
import { UpdateAuthorDto } from './update-author.dto';

function validArticle(overrides: Record<string, unknown> = {}) {
  return plainToInstance(CreateArticleDto, {
    slug: 'hello-world',
    title: 'Hello',
    excerpt: 'Short intro',
    bodyMarkdown: 'Body text',
    primaryCategoryId: randomUUID(),
    authorProfileId: randomUUID(),
    ...overrides,
  });
}

describe('blog DTOs', () => {
  it('accepts a well-formed slug and rejects malformed ones', async () => {
    expect(await validate(validArticle())).toEqual([]);

    const errors = await validate(validArticle({ slug: 'Not A Slug!' }));
    expect(errors.map((e) => e.property)).toContain('slug');
  });

  it('trims string fields through the transform', async () => {
    const dto = validArticle({ title: '  Hello  ' });
    expect(dto.title).toBe('Hello');
    expect(await validate(dto)).toEqual([]);
  });

  it('coerces the page query string to a number with a default of 1', async () => {
    const dto = plainToInstance(PageQueryDto, { page: '3' });
    expect(dto.page).toBe(3);
    expect(dto.pageNumber).toBe(3);
    expect(await validate(dto)).toEqual([]);

    const empty = plainToInstance(PageQueryDto, {});
    expect(empty.pageNumber).toBe(1);
  });

  it('defaults the sitemap pageSize to 500 and coerces it', async () => {
    const dto = plainToInstance(PublicSitemapQueryDto, { pageSize: '25' });
    expect(dto.pageSize).toBe(25);
    expect(dto.pageSizeValue).toBe(25);
    expect(await validate(dto)).toEqual([]);

    const empty = plainToInstance(PublicSitemapQueryDto, {});
    expect(empty.pageNumber).toBe(1);
    expect(empty.pageSizeValue).toBe(500);
  });

  it('coerces the multipart boolean isActive', async () => {
    const dto = plainToInstance(UpdateAuthorDto, { isActive: 'false' });
    expect(dto.isActive).toBe(false);
    expect(await validate(dto)).toEqual([]);

    const on = plainToInstance(UpdateAuthorDto, { isActive: 'true' });
    expect(on.isActive).toBe(true);
  });
});
