/**
 * Date-bound helpers for `from`/`to` query filters.
 *
 * A bare `YYYY-MM-DD` means the whole LOCAL calendar day; a full date-time is
 * the exact instant it parses to. Reading a bare date with `new Date(value)`
 * would pin it to UTC midnight, which is 03:30 in Asia/Tehran and cuts the
 * first hours of the day out of the window.
 */

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A `YYYY-MM-DD` string as local midnight, or `null` for anything else. */
function parseDateOnly(value: string): Date | null {
  const match = DATE_ONLY.exec(value);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** Local midnight of the day `date` falls on. */
export function startOfLocalDay(date: Date): Date {
  const start = new Date(date.getTime());
  start.setHours(0, 0, 0, 0);
  return start;
}

/** The last millisecond of the local day `date` falls on. */
export function endOfLocalDay(date: Date): Date {
  const next = startOfLocalDay(date);
  next.setDate(next.getDate() + 1);
  return new Date(next.getTime() - 1);
}

/**
 * One bound of a filter: a bare date expands to the local start (`from`) or
 * end (`to`) of that day, anything else is the exact parsed instant.
 */
export function resolveDateBound(value: string, bound: 'from' | 'to'): Date {
  const dateOnly = parseDateOnly(value);
  if (!dateOnly) return new Date(value);
  return bound === 'from' ? startOfLocalDay(dateOnly) : endOfLocalDay(dateOnly);
}

/** Inclusive `from`/`to` window; `undefined` means "all time". */
export function localDateWindow(
  from?: string,
  to?: string,
): { gte?: Date; lte?: Date } | undefined {
  if (!from && !to) return undefined;
  return {
    ...(from ? { gte: resolveDateBound(from, 'from') } : {}),
    ...(to ? { lte: resolveDateBound(to, 'to') } : {}),
  };
}
