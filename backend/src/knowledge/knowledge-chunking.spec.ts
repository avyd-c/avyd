import {
  chunkKnowledgeDocument,
  knowledgeContentHash,
  knowledgeTokens,
  normalizeKnowledgeText,
} from './knowledge-chunking';

describe('normalizeKnowledgeText', () => {
  it('folds Arabic ي ك ة and ZWNJ so Persian spellings meet', () => {
    expect(normalizeKnowledgeText('يک كتاب می‌شود')).toBe('یک کتاب می شود');
  });

  it('folds Persian digits to ASCII and lowercases Latin', () => {
    expect(normalizeKnowledgeText('ABC ۳۰')).toBe('abc 30');
  });
});

describe('chunkKnowledgeDocument', () => {
  it('splits on headings and keeps the heading per chunk', () => {
    const chunks = chunkKnowledgeDocument({
      sourcePath: 'docs/x.md',
      content: '# راهنما\nمقدمه کوتاه.\n\n## رسپی\nاز بخش رسپی تعریف کنید.\n',
    });
    expect(chunks.map((c) => c.heading)).toEqual(['راهنما', 'رسپی']);
    expect(chunks[1].contentNorm).toContain('رسپی');
    expect(chunks.map((c) => c.ord)).toEqual([0, 1]);
  });

  it('cuts long sections under the cap', () => {
    const paragraph = 'واژه '.repeat(600);
    const chunks = chunkKnowledgeDocument({
      sourcePath: 'docs/x.md',
      content: `# ت\n${paragraph}`,
    });
    expect(chunks.length).toBeGreaterThan(1);
    expect(
      Math.max(...chunks.map((c) => c.content.length)),
    ).toBeLessThanOrEqual(1_300);
  });

  it('hash is stable and content-sensitive', () => {
    expect(knowledgeContentHash('a')).toBe(knowledgeContentHash('a'));
    expect(knowledgeContentHash('a')).not.toBe(knowledgeContentHash('b'));
  });
});

describe('knowledgeTokens', () => {
  it('tokenizes Persian words', () => {
    expect(knowledgeTokens('تعریف رسپی در اپ')).toContain('رسپی');
  });
});
