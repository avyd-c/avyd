import * as fs from 'fs';
import * as path from 'path';

function loadCatalog(lang: string): Record<string, Record<string, string>> {
  const dir = path.join(__dirname, lang);
  const out: Record<string, Record<string, string>> = {};
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json')) continue;
    const namespace = file.slice(0, -'.json'.length);
    out[namespace] = JSON.parse(
      fs.readFileSync(path.join(dir, file), 'utf8'),
    ) as Record<string, string>;
  }
  return out;
}

describe('i18n parity (fa/en)', () => {
  it('covers the same namespaces in both languages', () => {
    const fa = loadCatalog('fa');
    const en = loadCatalog('en');

    // A namespace present in one language and absent in the other renders the
    // raw key on the wire for every route that throws it.
    expect(Object.keys(en).sort()).toEqual(Object.keys(fa).sort());
  });

  it('holds the same keys per namespace in both languages', () => {
    const fa = loadCatalog('fa');
    const en = loadCatalog('en');

    for (const namespace of Object.keys(fa).sort()) {
      // `fa` is the source of truth: full Persian sentences. A key missing
      // from `en` falls back to Persian; a key missing from `fa` renders raw.
      expect(Object.keys(en[namespace] ?? {}).sort()).toEqual(
        Object.keys(fa[namespace]).sort(),
      );
    }
  });
});
