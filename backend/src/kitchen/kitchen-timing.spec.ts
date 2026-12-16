import {
  KITCHEN_ORDER_STATUSES,
  kitchenElapsedSeconds,
  kitchenEnteredAt,
} from './kitchen-timing';

const createdAt = new Date('2026-12-16T10:00:00.000Z');
const at = (iso: string) => new Date(iso);

describe('kitchen timing', () => {
  it('exposes exactly the three statuses a kitchen queue shows', () => {
    expect(KITCHEN_ORDER_STATUSES).toEqual(['confirmed', 'preparing', 'ready']);
  });

  describe('kitchenEnteredAt', () => {
    it('measures from the earliest entry into a kitchen status, not the latest', () => {
      const entered = kitchenEnteredAt(
        [
          { to: 'confirmed', at: at('2026-12-16T10:01:00.000Z') },
          { to: 'preparing', at: at('2026-12-16T10:04:00.000Z') },
          { to: 'ready', at: at('2026-12-16T10:07:00.000Z') },
        ],
        createdAt,
      );

      // The acceptance criterion: confirmed 7 minutes ago still reads ~7
      // minutes after the order moved on to preparing/ready.
      expect(entered.toISOString()).toBe('2026-12-16T10:01:00.000Z');
    });

    it('ignores entries that never entered the kitchen (pending, cancelled)', () => {
      const entered = kitchenEnteredAt(
        [
          { to: 'pending', at: at('2026-12-16T09:58:00.000Z') },
          { to: 'confirmed', at: at('2026-12-16T10:01:00.000Z') },
          { to: 'cancelled', at: at('2026-12-16T10:02:00.000Z') },
        ],
        createdAt,
      );

      expect(entered.toISOString()).toBe('2026-12-16T10:01:00.000Z');
    });

    it('does not trust the order of the rows, only their timestamps', () => {
      const entered = kitchenEnteredAt(
        [
          { to: 'preparing', at: at('2026-12-16T10:04:00.000Z') },
          { to: 'confirmed', at: at('2026-12-16T10:01:00.000Z') },
        ],
        createdAt,
      );

      expect(entered.toISOString()).toBe('2026-12-16T10:01:00.000Z');
    });

    it('falls back to the order creation time when no status entry exists', () => {
      expect(kitchenEnteredAt([], createdAt)).toBe(createdAt);
    });

    it('skips unreadable timestamps instead of producing an invalid date', () => {
      const entered = kitchenEnteredAt(
        [
          { to: 'confirmed', at: new Date('not-a-date') },
          { to: 'preparing', at: at('2026-12-16T10:04:00.000Z') },
        ],
        createdAt,
      );

      expect(entered.toISOString()).toBe('2026-12-16T10:04:00.000Z');
    });
  });

  describe('kitchenElapsedSeconds', () => {
    it('returns whole elapsed seconds on the server clock', () => {
      expect(
        kitchenElapsedSeconds(
          at('2026-12-16T10:01:00.000Z'),
          at('2026-12-16T10:07:30.500Z'),
        ),
      ).toBe(390);
    });

    it('never returns a negative elapsed time (server clock moved back)', () => {
      expect(
        kitchenElapsedSeconds(
          at('2026-12-16T10:07:00.000Z'),
          at('2026-12-16T10:01:00.000Z'),
        ),
      ).toBe(0);
    });

    it('clamps an unreadable entry to zero rather than NaN', () => {
      expect(
        kitchenElapsedSeconds(
          new Date('not-a-date'),
          at('2026-12-16T10:07:00.000Z'),
        ),
      ).toBe(0);
    });
  });
});
