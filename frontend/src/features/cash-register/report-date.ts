export const toDateInput = (iso: string | null): string => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

/**
 * Local-noon ISO for a `YYYY-MM-DD` day, the value the Jalali picker expects.
 * A bare date parses as UTC midnight (`new Date("2026-09-30")`), which lands on
 * the previous local day west of UTC; noon keeps the picked day in every
 * timezone. Empty or unparseable input maps to "" (an empty picker).
 */
export const toPickerValue = (dateInput: string): string => {
  if (!dateInput) return "";
  const d = new Date(`${dateInput}T12:00:00`);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
};


/**
 * UTC day bounds for a `YYYY-MM-DD` date. The backend compares these ISO
 * instants against UTC `createdAt`/`clockInAt`, so the bounds must be built in
 * UTC rather than in the browser timezone.
 */
export const toIsoStart = (date: string): string => {
  const d = new Date(`${date}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
};

export const toIsoEnd = (date: string): string => {
  const d = new Date(`${date}T23:59:59.999Z`);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
};
