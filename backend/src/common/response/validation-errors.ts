import type { ValidationError } from 'class-validator';
import type { ApiFieldError } from './types';

/**
 * Turns a `class-validator` error tree into the per-field shape on the wire.
 *
 * Pure: both the key resolution and the tree walk take a `translate` callback
 * rather than importing `nestjs-i18n`, which is why this is spec-testable
 * without a DI container (importing the real I18nModule inside a Jest spec
 * breaks its readdirp/chokidar loader chain).
 */

/**
 * Namespace for i18n keys that came from a constraint without an explicit
 * message, or from an explicit message that is a bare snake_case key.
 * `docs/05-api/response-contract.md` §5.3.
 */
export const VALIDATION_NAMESPACE = 'validation';

/** Sentinel `field` for an error attached to the body rather than a property. */
export const ROOT_FIELD = '(body)';

/**
 * Constraint names that must win over the alphabetical pick on the same field.
 *
 * These describe the *shape* of the submission rather than the value, and
 * "this field does not exist" is the more useful thing to tell someone who
 * mis-typed a key than "must be a string".
 */
export const STRUCTURAL_CONSTRAINTS: readonly string[] = [
  'unknownValue',
  'whitelistValidation',
  'isDefined',
  'isNotEmpty',
];

/**
 * Resolve the i18n key for one failing constraint.
 *
 * The rule that makes this work: an *explicit* DTO message is a bare
 * snake_case key (`'quantity_positive'`), whereas a class-validator default
 * message is an English sentence containing whitespace (`'qty must not be less
 * than 1'`). Anything with whitespace is therefore a default and falls back to
 * the constraint name, so an un-translated DTO can never put English on the
 * wire.
 *
 * A dotted key already names its namespace (`'order.type_invalid'`) and is
 * used verbatim; a bare key is namespaced into `validation.`.
 */
export function resolveValidationKey(
  rawMessage: string | undefined,
  constraintName: string,
): string {
  const candidate = typeof rawMessage === 'string' ? rawMessage.trim() : '';
  const isExplicit = candidate.length > 0 && !/\s/.test(candidate);

  if (isExplicit) {
    return candidate.includes('.')
      ? candidate
      : `${VALIDATION_NAMESPACE}.${candidate}`;
  }
  return `${VALIDATION_NAMESPACE}.${constraintName}`;
}

/** Join a parent path with a child property, skipping empty segments. */
function joinPath(parent: string, property: string | undefined): string {
  if (property === undefined || property === null || property === '') {
    return parent;
  }
  return parent === '' ? property : `${parent}.${property}`;
}

/**
 * Pick the single constraint to report for a field.
 *
 * Deterministic: structural constraints first (alphabetically among
 * themselves), then everything else alphabetically. Without this the winner
 * depended on the key order class-validator happened to emit, so the same
 * input could produce different messages between runs.
 */
function pickConstraint(constraints: Record<string, unknown>): string {
  const names = Object.keys(constraints).sort();
  const structural = names.filter((name) =>
    STRUCTURAL_CONSTRAINTS.includes(name),
  );
  const pool = structural.length > 0 ? structural : names;
  return pool[0];
}

/**
 * Flatten a validation error tree to one entry per field.
 *
 * `class-validator` represents a failing array item as a child whose
 * `property` is the index as a string, so `@ValidateNested({ each: true })` on
 * `items` with a failing `qty` on the first element yields `items.0.qty`.
 */
export function flattenValidationErrors(
  errors: ValidationError[],
  translate: (key: string) => string,
): ApiFieldError[] {
  const out: ApiFieldError[] = [];

  const walk = (nodes: ValidationError[], parent: string): void => {
    for (const node of nodes) {
      const nameless =
        node.property === undefined ||
        node.property === null ||
        node.property === '';
      const atRoot = parent === '';

      // A nameless node at the root *is* the body; a nameless node anywhere
      // else is just an anonymous grouping level, so it must not add a segment.
      const path =
        nameless && atRoot ? ROOT_FIELD : joinPath(parent, node.property);
      const childParent = nameless && atRoot ? '' : path;

      const constraints: Record<string, unknown> =
        node.constraints && typeof node.constraints === 'object'
          ? (node.constraints as Record<string, unknown>)
          : {};

      const constraintNames = Object.keys(constraints);

      if (constraintNames.length > 0) {
        const name = pickConstraint(constraints);
        const raw = constraints[name];
        const code = resolveValidationKey(
          typeof raw === 'string' ? raw : undefined,
          name,
        );
        out.push({ field: path, code, message: translate(code) });
      }

      if (Array.isArray(node.children) && node.children.length > 0) {
        walk(node.children, childParent);
      }
    }
  };

  walk(errors, '');
  return out;
}
