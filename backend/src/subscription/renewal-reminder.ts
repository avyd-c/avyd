/** Milliseconds in one day; the reminder day is a UTC calendar day. */
const DAY_MS = 86_400_000;

/**
 * The UTC day a reminder run covers, half-open: `[start, end)`.
 *
 * Reminders are keyed by the day a term ends, so a run at 23:59 and a run at
 * 00:01 the next day must not both select the same owner. UTC is the calendar
 * the database stores; Tehran's offset never shifts a boundary here.
 */
export function reminderDayBounds(now: Date): { start: Date; end: Date } {
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  return { start, end: new Date(start.getTime() + DAY_MS) };
}

/** `YYYY-MM-DD` (UTC): the day dimension of the dedupe key. */
export function reminderDateKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * One cache key per owner per day.
 *
 * The day is part of the key so tomorrow's reminder is not suppressed by
 * today's, and every run on the same day collapses into one send.
 */
export function reminderCacheKey(userId: string, dateKey: string): string {
  return `subscription-reminder:${userId}:${dateKey}`;
}
