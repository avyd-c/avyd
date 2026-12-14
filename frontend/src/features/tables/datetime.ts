/**
 * Date/time mapping between the wire (ISO instants) and the form controls:
 * the Jalali picker stores a local-noon ISO of the picked day, and the time is
 * a separate `HH:mm` input.
 *
 * Every helper is timezone-safe by construction: the calendar day is always
 * read from the instant's LOCAL fields and rebuilt at local noon — the same
 * rule `JalaliDateField` follows — so the backend's local calendar day never
 * shifts across timezones.
 */

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

function toDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

const pad = (value: number) => String(value).padStart(2, "0");

/** Local noon ISO of the day the instant falls on (`""` when unreadable). */
export function dayOf(value: string): string {
  const date = toDate(value);
  if (!date) return "";
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    12
  ).toISOString();
}

/** `HH:mm` of the instant in the browser's timezone (`""` when unreadable). */
export function timeOf(value: string): string {
  const date = toDate(value);
  return date ? `${pad(date.getHours())}:${pad(date.getMinutes())}` : "";
}

/** Both controls' values for one instant. */
export function splitDateTime(value: string): { date: string; time: string } {
  return { date: dayOf(value), time: timeOf(value) };
}

/**
 * The instant at `time` on the day `date` names. `date` is any ISO of that day
 * (the picker sends noon) and `time` is `HH:mm`. `""` when either side is
 * invalid, so the schema reports it instead of storing an epoch.
 */
export function combineDateTime(date: string, time: string): string {
  const day = toDate(date);
  const match = TIME_PATTERN.exec(time.trim());
  if (!day || !match) return "";
  return new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    Number(match[1]),
    Number(match[2])
  ).toISOString();
}

/**
 * Keep the rows whose instant falls inside the inclusive local-day range.
 * Either bound may be empty (open-ended); a row with an unreadable value is
 * dropped, and an empty range returns the list untouched.
 */
export function filterByDayRange<T>(
  items: T[],
  from: string,
  to: string,
  getValue: (item: T) => string
): T[] {
  const fromDate = toDate(from);
  const toDateValue = toDate(to);
  if (!fromDate && !toDateValue) return items;

  const startOfDay = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  // Exclusive: the day after `to`, so `to` itself is included whole.
  const endOfDay = (date: Date) =>
    new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate() + 1
    ).getTime();

  const fromTime = fromDate ? startOfDay(fromDate) : null;
  const toTime = toDateValue ? endOfDay(toDateValue) : null;

  return items.filter((item) => {
    const value = toDate(getValue(item));
    if (!value) return false;
    const time = value.getTime();
    if (fromTime !== null && time < fromTime) return false;
    if (toTime !== null && time >= toTime) return false;
    return true;
  });
}
