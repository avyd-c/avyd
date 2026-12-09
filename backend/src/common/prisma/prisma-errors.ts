/**
 * Structural helpers for Prisma errors.
 *
 * They read `code`/`meta` instead of using `instanceof`, so a test double, a
 * second generated-client copy or a driver-wrapped error still maps to the
 * caller's own mistake instead of an opaque 500. The service layer decides
 * which i18n key each collision means; this file only classifies.
 */

type PrismaErrorLike = {
  code?: unknown;
  meta?: { target?: unknown } & Record<string, unknown>;
};

export const PRISMA_UNIQUE_VIOLATION = 'P2002';
export const PRISMA_NOT_FOUND = 'P2025';
export const PRISMA_FOREIGN_KEY_VIOLATION = 'P2003';

export function prismaCode(err: unknown): string | null {
  if (typeof err !== 'object' || err === null) return null;
  const code = (err as PrismaErrorLike).code;
  return typeof code === 'string' ? code : null;
}

export function isPrismaCode(err: unknown, code: string): boolean {
  return prismaCode(err) === code;
}

export function isUniqueViolation(err: unknown): boolean {
  return isPrismaCode(err, PRISMA_UNIQUE_VIOLATION);
}

export function isForeignKeyViolation(err: unknown): boolean {
  return isPrismaCode(err, PRISMA_FOREIGN_KEY_VIOLATION);
}

/** Comma-separated column list Prisma reports for a unique collision. */
export function uniqueViolationTargets(err: unknown): string {
  if (!isUniqueViolation(err)) return '';
  const target = (err as PrismaErrorLike).meta?.target;
  if (Array.isArray(target)) return target.join(',');
  return typeof target === 'string' ? target : '';
}
