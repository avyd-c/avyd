import {
  cosineSimilarity,
  keywordScore,
  rankChunks,
} from './knowledge-retrieval';

const chunk = (id: string, heading: string, contentNorm: string) => ({
  id,
  heading,
  contentNorm,
  embedding: [] as number[],
});

describe('keywordScore', () => {
  it('boosts heading matches over body matches', () => {
    const inHeading = chunk('a', 'رسپی', 'متن عمومی');
    const inBody = chunk('b', 'عمومی', 'رسپی اینجا آمده است');
    expect(keywordScore('رسپی', inHeading)).toBeGreaterThan(
      keywordScore('رسپی', inBody),
    );
  });

  it('scores zero when nothing matches (abstention material)', () => {
    expect(keywordScore('صندوق', chunk('a', 'رسپی', 'متن'))).toBe(0);
  });

  it('a stopword-only query scores zero even when the chunk is full of stopwords', () => {
    const stopwordChunk = chunk('a', 'در است به', 'در این به آن است چه چرا');
    expect(keywordScore('در به از است چه چرا', stopwordChunk)).toBe(0);
    expect(keywordScore('در این سیستم به چه صورت است', stopwordChunk)).toBe(0);
  });
});

describe('cosineSimilarity', () => {
  it('is 1 for parallel, 0 for orthogonal, 0 for mismatched lengths', () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosineSimilarity([1], [1, 2])).toBe(0);
    expect(cosineSimilarity([], [])).toBe(0);
  });
});

describe('rankChunks', () => {
  it('keyword-only when no embedding is present', () => {
    const ranked = rankChunks(
      [chunk('a', 'رسپی', 'تعریف رسپی'), chunk('b', 'صندوق', 'متن دیگر')],
      'رسپی',
      null,
    );
    expect(ranked.map((r) => r.chunk.id)).toEqual(['a']);
  });

  it('vector-only hits surface when keywords miss', () => {
    const withVector = {
      ...chunk('a', 'عمومی', 'متن متفاوت'),
      embedding: [1, 0],
    };
    const ranked = rankChunks([withVector], 'واژه‌ای دیگر', [1, 0]);
    expect(ranked.map((r) => r.chunk.id)).toEqual(['a']);
    expect(ranked[0].vectorScore).toBeCloseTo(1);
  });

  it('returns [] when nothing matches either ranking', () => {
    expect(rankChunks([chunk('a', 'رسپی', 'متن')], 'صندوق', null)).toEqual([]);
  });
});
