import { BadRequestException, Injectable } from '@nestjs/common';

/**
 * Canonical units used across the inventory module. Persian "عدد" and common
 * aliases are normalized to the canonical form before any calculation.
 */
export type CanonicalUnit = 'kg' | 'g' | 'mg' | 'liter' | 'ml' | 'pcs';

export type UnitType = 'MASS' | 'VOLUME' | 'COUNT';
export type BaseUnit = 'g' | 'ml' | 'pcs';

const ALIASES: Record<string, CanonicalUnit> = {
  kg: 'kg',
  g: 'g',
  mg: 'mg',
  liter: 'liter',
  l: 'liter',
  ml: 'ml',
  pcs: 'pcs',
  piece: 'pcs',
  pieces: 'pcs',
  عدد: 'pcs',
};

const UNIT_TYPES: Record<CanonicalUnit, UnitType> = {
  kg: 'MASS',
  g: 'MASS',
  mg: 'MASS',
  liter: 'VOLUME',
  ml: 'VOLUME',
  pcs: 'COUNT',
};

/** Factor converting one canonical unit into its type base unit. */
const TO_BASE_FACTOR: Record<CanonicalUnit, number> = {
  kg: 1000,
  g: 1,
  mg: 0.001,
  liter: 1000,
  ml: 1,
  pcs: 1,
};

const BASE_UNIT_BY_TYPE: Record<UnitType, BaseUnit> = {
  MASS: 'g',
  VOLUME: 'ml',
  COUNT: 'pcs',
};

export class InvalidUnitError extends Error {
  constructor(unit: string) {
    super(`Invalid unit: ${unit}`);
    this.name = 'InvalidUnitError';
  }
}

export class UnitMismatchError extends Error {
  constructor(from: string, to: string) {
    super(`Cannot convert ${from} to ${to}: incompatible unit types`);
    this.name = 'UnitMismatchError';
  }
}

export class InvalidQuantityError extends Error {
  constructor(qty: number) {
    super(`Quantity must be greater than zero, got: ${qty}`);
    this.name = 'InvalidQuantityError';
  }
}

/** Every bare i18n key a unit-conversion failure can become on the wire. */
export type UnitErrorKey =
  | 'inventory.invalid_unit'
  | 'inventory.unit_mismatch'
  | 'inventory.invalid_quantity';

/**
 * The single mapping from a unit-conversion failure to its translated message
 * key. Services must not re-implement this `instanceof` chain: an unmapped
 * domain error falls through `AllExceptionsFilter` as a generic 500.
 */
export function unitErrorKey(err: unknown): UnitErrorKey | null {
  if (err instanceof InvalidUnitError) return 'inventory.invalid_unit';
  if (err instanceof UnitMismatchError) return 'inventory.unit_mismatch';
  if (err instanceof InvalidQuantityError) return 'inventory.invalid_quantity';
  return null;
}

/**
 * Runs a unit conversion and translates its domain errors into the 400 the
 * wire expects. Anything else is rethrown untouched, so a real bug still
 * surfaces as a 500 instead of being disguised as bad input.
 */
export function withUnitErrors<T>(operation: () => T): T {
  try {
    return operation();
  } catch (err) {
    const key = unitErrorKey(err);
    if (key) throw new BadRequestException(key);
    throw err;
  }
}

export function normalizeUnit(unit: string): CanonicalUnit {
  const key = String(unit ?? '')
    .trim()
    .toLowerCase();
  const canonical = ALIASES[key] ?? ALIASES[String(unit ?? '').trim()];
  if (!canonical) throw new InvalidUnitError(unit);
  return canonical;
}

export function getUnitType(unit: string): UnitType {
  return UNIT_TYPES[normalizeUnit(unit)];
}

export function getBaseUnit(unit: string): BaseUnit {
  return BASE_UNIT_BY_TYPE[getUnitType(unit)];
}

export function assertSameUnitType(from: string, to: string): void {
  if (getUnitType(from) !== getUnitType(to)) {
    throw new UnitMismatchError(from, to);
  }
}

function assertPositiveQty(qty: number): void {
  if (!Number.isFinite(qty) || qty <= 0) throw new InvalidQuantityError(qty);
}

/**
 * Convert any supported quantity into its type base unit (g / ml / pcs).
 * All stock levels, batch quantities and transaction quantities are stored
 * in base units; original unit/qty are kept alongside for display.
 */
export function toBaseQuantity(
  qty: number,
  unit: string,
): { qtyBase: number; baseUnit: BaseUnit } {
  assertPositiveQty(qty);
  const canonical = normalizeUnit(unit);
  return {
    qtyBase: qty * TO_BASE_FACTOR[canonical],
    baseUnit: BASE_UNIT_BY_TYPE[UNIT_TYPES[canonical]],
  };
}

/** Convert a quantity between two units of the same type. */
export function convertQuantity(qty: number, from: string, to: string): number {
  assertPositiveQty(qty);
  const fromCanonical = normalizeUnit(from);
  const toCanonical = normalizeUnit(to);
  if (UNIT_TYPES[fromCanonical] !== UNIT_TYPES[toCanonical]) {
    throw new UnitMismatchError(from, to);
  }
  return (qty * TO_BASE_FACTOR[fromCanonical]) / TO_BASE_FACTOR[toCanonical];
}

@Injectable()
export class UnitConversionService {
  normalize = normalizeUnit;
  typeOf = getUnitType;
  baseOf = getBaseUnit;
  toBase = toBaseQuantity;
  convert = convertQuantity;
  assertCompatible = assertSameUnitType;
}
