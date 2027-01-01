import * as fs from 'fs';
import * as path from 'path';

/**
 * Every `ns.key` literal the server can put on the wire must resolve in both
 * locales — `nestjs-i18n` returns a missing key verbatim, so a typo'd key
 * renders as raw `menu.menu_not_fond` in production Persian.
 *
 * Scope: non-spec sources with comments stripped. Specs are excluded because
 * they feed synthetic inputs (`'quantity_positive'`) to pure functions, and
 * comments because they quote keys as documentation — neither reaches the wire.
 */

const NAMESPACES = [
  'common',
  'auth',
  'user',
  'menu',
  'order',
  'inventory',
  'validation',
  'upload',
  'admin',
  'media',
  'push',
  'assistant',
  'subscription',
  'message',
  'complaint',
  'rating',
  'shift',
  'employee',
  'cash_register',
  'reports',
  'recommendations',
  'customer',
  'expense',
  'table',
  'kitchen',
  'campaign',
  'blog',
] as const;

const KEY_RE = new RegExp(
  `['"](${NAMESPACES.join('|')})\\.[a-z0-9_]+['"]`,
  'g',
);

function stripComments(source: string): string {
  return (
    source
      // Block comments first so `//` inside them is not misread.
      .replace(/\/\*[\s\S]*?\*\//g, '')
      // Line comments. Backend sources carry no `//` inside string literals
      // on the same line as a key, so a plain strip is safe here.
      .replace(/\/\/.*$/gm, '')
  );
}

function collectUsedKeys(srcDir: string): Set<string> {
  const used = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && entry.name.endsWith('.ts')) {
        if (entry.name.endsWith('.spec.ts')) continue;
        const source = stripComments(fs.readFileSync(full, 'utf8'));
        for (const match of source.matchAll(KEY_RE)) {
          used.add(match[0].slice(1, -1));
        }
      }
    }
  };
  walk(srcDir);
  return used;
}

function loadKeys(lang: string, namespace: string): Set<string> {
  const file = path.join(__dirname, lang, `${namespace}.json`);
  return new Set(
    Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')) as object),
  );
}

describe('i18n catalogue', () => {
  it('resolves every key the code can send in both languages', () => {
    const srcDir = path.join(__dirname, '..');
    const missing: string[] = [];

    for (const key of [...collectUsedKeys(srcDir)].sort()) {
      const [namespace] = key.split('.');
      for (const lang of ['fa', 'en']) {
        if (!loadKeys(lang, namespace).has(key.split('.')[1])) {
          missing.push(`${lang}/${namespace}.json lacks '${key}'`);
        }
      }
    }

    expect(missing).toEqual([]);
  });
});
