import {
  endOfLocalDay,
  localDateWindow,
  resolveDateBound,
  startOfLocalDay,
} from './date-range';

describe('date-range helpers', () => {
  describe('startOfLocalDay / endOfLocalDay', () => {
    it('snap to local midnight and the last millisecond of that local day', () => {
      const noon = new Date(2026, 8, 30, 12, 34, 56, 789);

      expect(startOfLocalDay(noon)).toEqual(new Date(2026, 8, 30, 0, 0, 0, 0));
      expect(endOfLocalDay(noon)).toEqual(
        new Date(2026, 8, 30, 23, 59, 59, 999),
      );
    });
  });

  describe('resolveDateBound', () => {
    it('expands a bare from date to local start of day', () => {
      expect(resolveDateBound('2026-09-01', 'from')).toEqual(
        new Date(2026, 8, 1, 0, 0, 0, 0),
      );
    });

    it('expands a bare to date to local end of day', () => {
      expect(resolveDateBound('2026-09-30', 'to')).toEqual(
        new Date(2026, 8, 30, 23, 59, 59, 999),
      );
    });

    it('keeps a full date-time as the exact instant, without expanding it', () => {
      const instant = '2026-09-01T10:00:00.000Z';

      expect(resolveDateBound(instant, 'from')).toEqual(new Date(instant));
      expect(resolveDateBound(instant, 'to')).toEqual(new Date(instant));
    });
  });

  describe('localDateWindow', () => {
    it('is undefined when neither bound is given', () => {
      expect(localDateWindow()).toBeUndefined();
    });

    it('expands both bare dates into one local-day window', () => {
      expect(localDateWindow('2026-09-01', '2026-09-01')).toEqual({
        gte: new Date(2026, 8, 1, 0, 0, 0, 0),
        lte: new Date(2026, 8, 1, 23, 59, 59, 999),
      });
    });

    it('keeps a single bound', () => {
      expect(localDateWindow(undefined, '2026-09-30')).toEqual({
        lte: new Date(2026, 8, 30, 23, 59, 59, 999),
      });
      expect(localDateWindow('2026-09-01')).toEqual({
        gte: new Date(2026, 8, 1, 0, 0, 0, 0),
      });
    });
  });
});
