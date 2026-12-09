import { BadRequestException } from '@nestjs/common';
import {
  normalizeUnit,
  getUnitType,
  getBaseUnit,
  toBaseQuantity,
  convertQuantity,
  assertSameUnitType,
  unitErrorKey,
  withUnitErrors,
} from './unit-conversion.service';

/** The value a throwing operation threw, without leaking `any` into the spec. */
function caught(operation: () => unknown): unknown {
  try {
    operation();
  } catch (err) {
    return err;
  }
  throw new Error('expected the operation to throw');
}

describe('UnitConversionService (units)', () => {
  describe('normalizeUnit', () => {
    it('normalizes Persian and alias units', () => {
      expect(normalizeUnit('عدد')).toBe('pcs');
      expect(normalizeUnit('piece')).toBe('pcs');
      expect(normalizeUnit('l')).toBe('liter');
      expect(normalizeUnit('KG')).toBe('kg');
    });

    it('rejects unknown units', () => {
      expect(() => normalizeUnit('box')).toThrow();
    });
  });

  describe('getUnitType', () => {
    it('classifies mass units', () => {
      expect(getUnitType('kg')).toBe('MASS');
      expect(getUnitType('g')).toBe('MASS');
    });

    it('classifies volume units', () => {
      expect(getUnitType('liter')).toBe('VOLUME');
      expect(getUnitType('ml')).toBe('VOLUME');
    });

    it('classifies count units', () => {
      expect(getUnitType('pcs')).toBe('COUNT');
      expect(getUnitType('عدد')).toBe('COUNT');
    });
  });

  describe('toBaseQuantity', () => {
    it('converts kg to grams (base)', () => {
      expect(toBaseQuantity(2, 'kg')).toEqual({ qtyBase: 2000, baseUnit: 'g' });
    });

    it('keeps grams as-is', () => {
      expect(toBaseQuantity(150, 'g')).toEqual({ qtyBase: 150, baseUnit: 'g' });
    });

    it('converts liter to milliliters (base)', () => {
      expect(toBaseQuantity(1.5, 'liter')).toEqual({
        qtyBase: 1500,
        baseUnit: 'ml',
      });
    });

    it('keeps count units as pieces', () => {
      expect(toBaseQuantity(2, 'عدد')).toEqual({ qtyBase: 2, baseUnit: 'pcs' });
    });

    it('rejects zero or negative quantities', () => {
      expect(() => toBaseQuantity(0, 'g')).toThrow();
      expect(() => toBaseQuantity(-5, 'kg')).toThrow();
    });
  });

  describe('convertQuantity', () => {
    it('converts recipe grams to stock kilograms precisely', () => {
      // Recipe defines 150g while stock is kept in kg-backed grams.
      expect(convertQuantity(150, 'g', 'kg')).toBeCloseTo(0.15, 10);
    });

    it('converts kg to g', () => {
      expect(convertQuantity(2, 'kg', 'g')).toBeCloseTo(2000, 10);
    });

    it('converts ml to liter', () => {
      expect(convertQuantity(500, 'ml', 'liter')).toBeCloseTo(0.5, 10);
    });

    it('returns same value for identical units', () => {
      expect(convertQuantity(3, 'pcs', 'عدد')).toBeCloseTo(3, 10);
    });

    it('refuses cross-type conversion (mass to volume)', () => {
      expect(() => convertQuantity(1, 'kg', 'liter')).toThrow();
    });

    it('refuses cross-type conversion (count to mass)', () => {
      expect(() => convertQuantity(1, 'pcs', 'g')).toThrow();
    });
  });

  describe('assertSameUnitType', () => {
    it('accepts g against an item stocked in kg', () => {
      expect(() => assertSameUnitType('g', 'kg')).not.toThrow();
    });

    it('rejects ml against an item stocked in g', () => {
      expect(() => assertSameUnitType('ml', 'g')).toThrow();
    });
  });

  describe('getBaseUnit', () => {
    it('returns g/ml/pcs base units', () => {
      expect(getBaseUnit('kg')).toBe('g');
      expect(getBaseUnit('liter')).toBe('ml');
      expect(getBaseUnit('عدد')).toBe('pcs');
    });
  });

  describe('unitErrorKey', () => {
    it('maps an unsupported unit to inventory.invalid_unit', () => {
      const err = caught(() => normalizeUnit('box'));

      expect(unitErrorKey(err)).toBe('inventory.invalid_unit');
    });

    it('maps a cross-family conversion to inventory.unit_mismatch', () => {
      const err = caught(() => assertSameUnitType('ml', 'g'));

      expect(unitErrorKey(err)).toBe('inventory.unit_mismatch');
    });

    it('maps a non-positive quantity to inventory.invalid_quantity', () => {
      const err = caught(() => toBaseQuantity(0, 'g'));

      expect(unitErrorKey(err)).toBe('inventory.invalid_quantity');
    });

    it('returns null for a failure that is not a unit-conversion error', () => {
      expect(unitErrorKey(new Error('database is down'))).toBeNull();
    });
  });

  describe('withUnitErrors', () => {
    it('passes a successful conversion through unchanged', () => {
      expect(withUnitErrors(() => normalizeUnit('KG'))).toBe('kg');
      expect(withUnitErrors(() => toBaseQuantity(2, 'kg').qtyBase)).toBe(2000);
    });

    it('turns an unsupported unit into a 400 carrying the bare key', () => {
      const err = caught(() => withUnitErrors(() => normalizeUnit('box')));

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.invalid_unit');
    });

    it('turns a cross-family unit into a 400 carrying the bare key', () => {
      const err = caught(() =>
        withUnitErrors(() => assertSameUnitType('liter', 'g')),
      );

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.unit_mismatch');
    });

    it('turns a non-positive quantity into a 400 carrying the bare key', () => {
      const err = caught(() => withUnitErrors(() => toBaseQuantity(-1, 'kg')));

      expect(err).toBeInstanceOf(BadRequestException);
      expect((err as Error).message).toBe('inventory.invalid_quantity');
    });

    it('rethrows an unrelated failure untouched', () => {
      const boom = new Error('database is down');

      expect(() =>
        withUnitErrors(() => {
          throw boom;
        }),
      ).toThrow(boom);
    });
  });
});
