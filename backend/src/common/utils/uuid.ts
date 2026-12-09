/**
 * UUID helpers for the PostgreSQL id type.
 *
 * Every id in the new schema is a UUID. Route params and DTO fields used to be
 * validated as Mongo ObjectIds, so a malformed id was a 400 from the validation
 * pipe and a well-formed-but-unknown id was a 404 from the service. Keeping that
 * split needs a format check here, not a database round-trip: a non-UUID would
 * otherwise make PostgreSQL raise `22P02` and surface as a 500.
 */

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

/** The id when it is a UUID, otherwise `null` — the 404 path, never a 500. */
export function toUuidOrNull(value: unknown): string | null {
  return isUuid(value) ? value.toLowerCase() : null;
}

/** `undefined`/`null`/`''` mean "no id", everything else must be a UUID. */
export function optionalUuid(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === '') return null;
  return toUuidOrNull(value);
}
