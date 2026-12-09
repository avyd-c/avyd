/**
 * Wire-compatibility helpers.
 *
 * The API contract predates the PostgreSQL migration and is keyed on `_id`
 * (Mongo's document key) in most responses. The database now returns `id`
 * (a UUID). Renaming the field on the wire would break the frontend, admin and
 * mobile clients, so the mapping is explicit at the boundary: root objects get
 * `_id` from `id`, and the existing serializers keep their shape.
 */

export type WithWireId<T extends { id: string }> = T & { _id: string };

/** Add `_id` to one root row without dropping any other field. */
export function withWireId<T extends { id: string }>(row: T): WithWireId<T> {
  return { ...row, _id: row.id };
}

/** Map a list of root rows; `undefined`/`null` stay empty, never throw. */
export function withWireIds<T extends { id: string }>(
  rows: readonly T[] | null | undefined,
): WithWireId<T>[] {
  return (rows ?? []).map(withWireId);
}
