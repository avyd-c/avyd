import {
  reminderCacheKey,
  reminderDateKey,
  reminderDayBounds,
} from './renewal-reminder';

describe('reminderDayBounds', () => {
  it('covers the UTC day containing the instant, half-open', () => {
    const { start, end } = reminderDayBounds(
      new Date('2026-12-12T15:30:00.000Z'),
    );

    expect(start.toISOString()).toBe('2026-12-12T00:00:00.000Z');
    expect(end.toISOString()).toBe('2026-12-13T00:00:00.000Z');
  });

  it('rolls over at UTC midnight, not at local midnight', () => {
    // 2026-12-12T21:00Z is already 2026-12-13 in Tehran (+03:30). The day that
    // matters is the UTC one, the same calendar the database stores.
    const { start } = reminderDayBounds(new Date('2026-12-12T21:00:00.000Z'));

    expect(start.toISOString()).toBe('2026-12-12T00:00:00.000Z');
  });

  it('handles the last day of a month and of a year', () => {
    const { start, end } = reminderDayBounds(
      new Date('2026-12-31T23:59:59.000Z'),
    );

    expect(start.toISOString()).toBe('2026-12-31T00:00:00.000Z');
    expect(end.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});

describe('reminderDateKey', () => {
  it('formats the UTC date as YYYY-MM-DD', () => {
    expect(reminderDateKey(new Date('2026-01-05T10:00:00.000Z'))).toBe(
      '2026-01-05',
    );
  });

  it('is stable across the hours of one UTC day', () => {
    expect(reminderDateKey(new Date('2026-01-05T00:00:00.000Z'))).toBe(
      reminderDateKey(new Date('2026-01-05T23:59:59.999Z')),
    );
  });
});

describe('reminderCacheKey', () => {
  it('namespaces one key per owner per day', () => {
    expect(reminderCacheKey('user-1', '2026-12-12')).toBe(
      'subscription-reminder:user-1:2026-12-12',
    );
  });

  it('separates two days, so tomorrow is not suppressed by today', () => {
    expect(reminderCacheKey('user-1', '2026-12-12')).not.toBe(
      reminderCacheKey('user-1', '2026-12-13'),
    );
  });
});
