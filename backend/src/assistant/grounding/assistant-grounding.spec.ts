import { randomUUID } from 'crypto';
import {
  ASSISTANT_EVIDENCE_SOURCE_ID_MAX,
  buildEvidence,
  buildGrounding,
  checkNumericClaims,
  collectSourceIds,
  extractNumbers,
  groundedFallback,
  normalizeDigits,
  redactForModel,
  type AssistantEvidence,
} from './assistant-grounding';

const menuItemId = randomUUID();
const inventoryItemId = randomUUID();

function evidence(
  overrides: Partial<AssistantEvidence> = {},
): AssistantEvidence {
  return {
    id: 'e1',
    kind: 'tool',
    tool: 'recipe_lookup',
    generatedAt: '2026-12-14T10:00:00.000Z',
    ...overrides,
  };
}

describe('assistant grounding', () => {
  describe('normalizeDigits', () => {
    it('maps Persian and Arabic-Indic digits to ASCII', () => {
      expect(normalizeDigits('۱۲۳۴۵۶۷۸۹۰')).toBe('1234567890');
      expect(normalizeDigits('١٢٣٤٥٦٧٨٩٠')).toBe('1234567890');
    });

    it('keeps separators and letters so amounts stay distinguishable', () => {
      expect(normalizeDigits('۲۵۰٬۰۰۰ تومان')).toBe('250٬000 تومان');
      expect(normalizeDigits('۱۲٫۵')).toBe('12٫5');
    });
  });

  describe('extractNumbers', () => {
    it('reads a formatted Persian amount as one value', () => {
      expect(extractNumbers('فروش ۲۵۰٬۰۰۰ تومان بود')).toEqual([250000]);
    });

    it('reads the same amount written with Latin separators', () => {
      expect(extractNumbers('revenue 250,000')).toEqual([250000]);
    });

    it('keeps a decimal fraction distinct from its digits', () => {
      expect(extractNumbers('۱۲٫۵')).toEqual([12.5]);
      expect(extractNumbers('۱۲۵')).toEqual([125]);
    });

    it('returns nothing when the text prints no number', () => {
      expect(extractNumbers('فروش خوب بود')).toEqual([]);
    });

    it('keeps an unparsable digit run as its raw token', () => {
      // Two decimal dots: Number() is NaN, but the run is still a claim the
      // caller has to see, not one silently dropped.
      expect(extractNumbers('۱.۲۳۴.۵۶۷')).toEqual(['1.234.567']);
    });
  });

  describe('checkNumericClaims', () => {
    const corpus = JSON.stringify({
      metrics: [{ label: 'فروش کل', value: '250,000' }],
      ingredients: 3,
    });

    it('passes a claim a tool reported under another spelling', () => {
      expect(checkNumericClaims('فروش ۲۵۰٬۰۰۰ تومان بود', corpus)).toBe(
        'passed',
      );
    });

    it('fails a number no tool output contains', () => {
      expect(checkNumericClaims('فروش ۹۹۹ تومان بود', corpus)).toBe('failed');
    });

    it('passes an answer with no numbers at all', () => {
      expect(checkNumericClaims('فروش خوب بود', corpus)).toBe('passed');
    });

    it('has nothing to check without tool output', () => {
      expect(checkNumericClaims('فروش ۹۹۹ تومان بود', '')).toBe('n/a');
    });

    it('fails an unparsable digit run instead of silently dropping it', () => {
      // The corpus prints the exact same text, but two unreadable tokens being
      // equal proves nothing about the number the model meant.
      expect(checkNumericClaims('جمع ۱.۲۳۴.۵۶۷ تومان', '1.234.567')).toBe(
        'failed',
      );
    });
  });

  describe('collectSourceIds', () => {
    it('collects ids from nested rows under their own keys', () => {
      expect(
        collectSourceIds({
          menu: { id: menuItemId, name: 'کافه' },
          items: [{ _id: inventoryItemId, qty: 3 }],
        }),
      ).toEqual([menuItemId, inventoryItemId]);
    });

    it('keeps every id of an array argument and drops duplicates', () => {
      const other = randomUUID();
      expect(
        collectSourceIds({ itemIds: [menuItemId, other, menuItemId] }),
      ).toEqual([menuItemId, other]);
    });

    it('ignores strings that are not under an id key', () => {
      expect(collectSourceIds({ name: menuItemId, note: 'x' })).toEqual([]);
    });

    it('stops at the cap', () => {
      const ids = Array.from(
        { length: ASSISTANT_EVIDENCE_SOURCE_ID_MAX + 5 },
        () => randomUUID(),
      );
      expect(collectSourceIds({ itemIds: ids })).toHaveLength(
        ASSISTANT_EVIDENCE_SOURCE_ID_MAX,
      );
    });
  });

  describe('buildEvidence', () => {
    it('builds one tool entry with the ids and window it was given', () => {
      const entry = buildEvidence({
        index: 0,
        tool: 'recipe_lookup',
        args: { menuItemId },
        sourceIds: [menuItemId, inventoryItemId, menuItemId],
        rowCount: 2,
        window: { from: '2026-12-01', to: '2026-12-14' },
        now: new Date('2026-12-14T10:00:00.000Z'),
      });

      expect(entry).toEqual({
        id: 'e1',
        kind: 'tool',
        tool: 'recipe_lookup',
        args: { menuItemId },
        window: { from: '2026-12-01', to: '2026-12-14' },
        rowCount: 2,
        sourceIds: [menuItemId, inventoryItemId],
        generatedAt: '2026-12-14T10:00:00.000Z',
      });
    });

    it('numbers entries by position and omits empty fields', () => {
      const entry = buildEvidence({ index: 2, tool: 'theme_suggest' });

      expect(entry.id).toBe('e3');
      expect(entry.args).toBeUndefined();
      expect(entry.window).toBeUndefined();
      expect(entry.rowCount).toBeUndefined();
      expect(entry.sourceIds).toBeUndefined();
    });
  });

  describe('buildGrounding', () => {
    it('is unverified when no tool grounded the answer', () => {
      expect(buildGrounding([], 'n/a')).toEqual({
        status: 'unverified',
        numericCheck: 'n/a',
        citationCheck: 'n/a',
        evidenceCount: 0,
      });
    });

    it('is verified when evidence exists and every number matched', () => {
      expect(buildGrounding([evidence()], 'passed')).toEqual({
        status: 'verified',
        numericCheck: 'passed',
        citationCheck: 'passed',
        evidenceCount: 1,
      });
    });

    it('is partial when a printed number could not be grounded', () => {
      expect(buildGrounding([evidence()], 'failed').status).toBe('partial');
    });
  });

  describe('groundedFallback', () => {
    it('repeats only report fields, never model prose', () => {
      expect(
        groundedFallback([
          {
            title: 'گزارش فروش',
            metrics: [
              { label: 'فروش کل', value: '250,000' },
              { label: 'تعداد سفارش', value: '3' },
            ],
          },
        ]),
      ).toBe('گزارش فروش — فروش کل: 250,000، تعداد سفارش: 3');
    });

    it('prints a bare title when the card had no metrics', () => {
      expect(groundedFallback([{ title: 'پیشنهاد قالب', metrics: [] }])).toBe(
        'پیشنهاد قالب',
      );
    });
  });

  describe('redactForModel (سند §۷/D1)', () => {
    it('strips contact and credential keys at any depth, keeping display data', () => {
      const payload = {
        title: 'بدهی‌ها',
        rows: [
          {
            customerName: 'علی',
            customerPhone: '09120000000',
            balance: 8000,
            nested: { email: 'a@b.c', token: 'secret', keep: 1 },
          },
        ],
        contact: '0912',
        passwordHash: '$2b$10$xyz',
      };
      const redacted = redactForModel(payload) as Record<string, unknown>;
      const printed = JSON.stringify(redacted);
      expect(printed).not.toContain('09120000000');
      expect(printed).not.toContain('secret');
      expect(printed).toContain('علی');
      expect(redacted.rows).toEqual([
        { customerName: 'علی', balance: 8000, nested: { keep: 1 } },
      ]);
    });

    it('complaint mode also drops free text, comment and reply fields', () => {
      const redacted = redactForModel(
        { type: 'service', text: 'متن حساس', comment: 'نظر', reply: 'پاسخ' },
        { forComplaints: true },
      );
      expect(redacted).toEqual({ type: 'service' });
    });
  });
});
