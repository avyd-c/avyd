import { randomUUID } from 'crypto';
import {
  ASSISTANT_CLARIFICATION_MAX_OPTIONS,
  ASSISTANT_CLARIFICATION_TTL_MS,
  AssistantAmbiguousTargetError,
  buildClarification,
  type AssistantClarificationOption,
} from './assistant-clarification';

const now = new Date('2026-12-14T10:00:00.000Z');

function option(index: number): AssistantClarificationOption {
  return {
    id: randomUUID(),
    label: `چای ${index}`,
    hint: `منوی ${index}`,
  };
}

describe('assistant clarification', () => {
  describe('buildClarification', () => {
    it('offers the matches as id + label choices with a five minute expiry', () => {
      const matches = [option(1), option(2)];

      const card = buildClarification(matches, 'کدام چای؟', now);

      expect(card.question).toBe('کدام چای؟');
      expect(card.options).toEqual(matches);
      expect(card.expiresAt).toBe(
        new Date(now.getTime() + ASSISTANT_CLARIFICATION_TTL_MS).toISOString(),
      );
      expect(typeof card.id).toBe('string');
      expect(card.id).not.toBe('');
    });

    it('caps a long match list at the readable maximum', () => {
      const matches = Array.from(
        { length: ASSISTANT_CLARIFICATION_MAX_OPTIONS + 3 },
        (_, index) => option(index),
      );

      const card = buildClarification(matches, 'کدام؟', now);

      expect(card.options).toHaveLength(ASSISTANT_CLARIFICATION_MAX_OPTIONS);
      expect(card.options[0]).toEqual(matches[0]);
    });

    it('omits a hint that is empty instead of sending a blank line', () => {
      const card = buildClarification(
        [{ id: randomUUID(), label: 'چای', hint: '' }],
        'کدام؟',
        now,
      );

      expect(card.options[0]).toEqual({
        id: expect.any(String) as unknown,
        label: 'چای',
      });
    });
  });

  describe('AssistantAmbiguousTargetError', () => {
    it('carries the candidates and the i18n key, not a rendered sentence', () => {
      const matches = [option(1), option(2)];

      const error = new AssistantAmbiguousTargetError(matches);

      expect(error.matches).toEqual(matches);
      expect(error.message).toBe('assistant.ambiguous_target');
      expect(error).toBeInstanceOf(Error);
    });
  });
});
