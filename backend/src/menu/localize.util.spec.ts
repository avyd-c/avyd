import { localizeField, localizeMenu, mergeTranslation } from './localize.util';

const menu = {
  name: 'منوی ناهار',
  description: 'توضیح فارسی',
  languages: ['fa', 'en'],
  defaultLanguage: 'fa',
  translations: [
    { lang: 'en', name: 'Lunch Menu', description: 'English desc' },
  ],
  categories: [
    {
      name: 'کباب‌ها',
      translations: [{ lang: 'en', name: 'Kebabs' }],
      items: [
        {
          name: 'کوبیده',
          description: 'دو سیخ',
          translations: [{ lang: 'en', name: 'Koobideh' }],
        },
      ],
    },
  ],
};

describe('localizeMenu', () => {
  it('returns translated fields for an enabled language', () => {
    const localized = localizeMenu(menu, 'en');
    expect(localized.lang).toBe('en');
    expect(localized.name).toBe('Lunch Menu');
    expect(localized.description).toBe('English desc');
    expect(localized.categories[0].name).toBe('Kebabs');
    expect(localized.categories[0].items[0].name).toBe('Koobideh');
  });

  it('falls back to base values when a translation is missing', () => {
    const localized = localizeMenu(menu, 'en');
    // Item description has no English entry — Persian base survives.
    expect(localized.categories[0].items[0].description).toBe('دو سیخ');
  });

  it('falls back to the default language for unknown codes', () => {
    const localized = localizeMenu(menu, 'de');
    expect(localized.lang).toBe('fa');
    expect(localized.name).toBe('منوی ناهار');
  });

  it('resolves missing lang param to the menu default', () => {
    const localized = localizeMenu(menu);
    expect(localized.lang).toBe('fa');
    expect(localized.name).toBe('منوی ناهار');
  });

  it('rejects disabled languages even when translations exist', () => {
    const localized = localizeMenu({ ...menu, languages: ['fa'] }, 'en');
    expect(localized.lang).toBe('fa');
    expect(localized.name).toBe('منوی ناهار');
  });

  it('keeps base values when the menu has no translations at all', () => {
    const plain = {
      name: 'منو',
      description: '',
      categories: [
        { name: 'دسته', items: [{ name: 'آیتم', description: '' }] },
      ],
    };
    const localized = localizeMenu(plain, 'en');
    expect(localized.name).toBe('منو');
    expect(localized.categories[0].items[0].name).toBe('آیتم');
  });
});

describe('localizeField', () => {
  it('prefers requested, then default, then base', () => {
    const translations = [
      { lang: 'en', name: 'EN' },
      { lang: 'fa', name: 'FA' },
    ];
    expect(localizeField('BASE', translations, 'en', 'fa', 'name')).toBe('EN');
    expect(localizeField('BASE', translations, 'ar', 'fa', 'name')).toBe('FA');
    expect(localizeField('BASE', [], 'ar', 'fa', 'name')).toBe('BASE');
  });

  it('ignores blank translation strings', () => {
    const translations = [{ lang: 'en', name: '   ' }];
    expect(localizeField('BASE', translations, 'en', 'fa', 'name')).toBe(
      'BASE',
    );
  });
});

describe('mergeTranslation', () => {
  it('adds the target row and keeps the other languages', () => {
    const merged = mergeTranslation(
      [{ lang: 'en', name: 'Lunch Menu' }],
      'ar',
      { name: 'قائمة طعام' },
    );

    // The untouched row keeps its own shape; only the merged row is normalised.
    expect(merged).toEqual([
      { lang: 'en', name: 'Lunch Menu' },
      { lang: 'ar', name: 'قائمة طعام', description: '' },
    ]);
  });

  it('patches one field and preserves the sibling of the same row', () => {
    // A whole-menu pass translates a name and a description of the same
    // entity in one run: the second merge must not drop the first.
    const merged = mergeTranslation(
      [{ lang: 'en', name: 'Lunch Menu', description: '' }],
      'en',
      { description: 'English desc' },
    );

    expect(merged).toEqual([
      { lang: 'en', name: 'Lunch Menu', description: 'English desc' },
    ]);
  });

  it('replaces a translation the owner wrote by hand', () => {
    const merged = mergeTranslation(
      [{ lang: 'en', name: 'Old human text', description: '' }],
      'en',
      { name: 'Freshly translated' },
    );

    expect(merged[0].name).toBe('Freshly translated');
  });

  it('drops a patch that is only whitespace rather than blanking the row', () => {
    const merged = mergeTranslation(
      [{ lang: 'en', name: 'Lunch Menu', description: '' }],
      'en',
      { name: '   ' },
    );

    expect(merged).toEqual([
      { lang: 'en', name: 'Lunch Menu', description: '' },
    ]);
  });

  it('never returns a row with neither field (the write would drop it)', () => {
    expect(mergeTranslation([], 'en', { name: '  ', description: '' })).toEqual(
      [],
    );
  });
});
