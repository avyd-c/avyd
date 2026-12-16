import {
  EMPLOYEE_CAPABILITIES,
  isEmployeeCapability,
  missingCapabilities,
  normalizeEmployeeCapabilities,
  sameCapabilities,
} from './employee-capabilities';

describe('employee capabilities', () => {
  it('lists every code exactly once', () => {
    expect(new Set(EMPLOYEE_CAPABILITIES).size).toBe(
      EMPLOYEE_CAPABILITIES.length,
    );
  });

  it('recognizes each declared code and rejects anything else', () => {
    for (const capability of EMPLOYEE_CAPABILITIES) {
      expect(isEmployeeCapability(capability)).toBe(true);
    }

    expect(isEmployeeCapability('orders:delete')).toBe(false);
    expect(isEmployeeCapability('inventory.read')).toBe(false);
    expect(isEmployeeCapability('')).toBe(false);
    expect(isEmployeeCapability(undefined)).toBe(false);
    expect(isEmployeeCapability(7)).toBe(false);
  });

  it('normalizes a stored row to known codes only', () => {
    expect(
      normalizeEmployeeCapabilities(['orders:read', 'nope', 'orders:read']),
    ).toEqual(['orders:read', 'orders:read']);
    expect(normalizeEmployeeCapabilities(null)).toEqual([]);
    expect(normalizeEmployeeCapabilities(undefined)).toEqual([]);
  });

  it('reports every required capability the grant does not cover', () => {
    expect(
      missingCapabilities(['orders:read'], ['orders:read', 'orders:write']),
    ).toEqual(['orders:write']);
    expect(missingCapabilities(['orders:read'], ['orders:read'])).toEqual([]);
    // A missing claim is an empty grant: it covers nothing.
    expect(missingCapabilities(undefined, ['orders:read'])).toEqual([
      'orders:read',
    ]);
    // An unknown code in the grant never satisfies a known requirement.
    expect(missingCapabilities(['orders.delete'], ['orders:read'])).toEqual([
      'orders:read',
    ]);
  });

  it('keeps a kitchen grant out of the order mutation capabilities (#203)', () => {
    const kitchen = ['kitchen:read', 'kitchen:write'];
    // Cancel, tender, refund and payment routes all require orders:write.
    expect(missingCapabilities(kitchen, ['orders:write'])).toEqual([
      'orders:write',
    ]);
    expect(missingCapabilities(kitchen, ['debts:write'])).toEqual([
      'debts:write',
    ]);
  });

  it('compares capability sets ignoring order but not duplicates', () => {
    const reordered = sameCapabilities(
      ['orders:read', 'orders:write'],
      ['orders:write', 'orders:read'],
    );
    expect(reordered).toBe(true);
    expect(sameCapabilities(['orders:read'], ['orders:write'])).toBe(false);
    expect(sameCapabilities(['orders:read'], [])).toBe(false);
    expect(
      sameCapabilities(['orders:read', 'orders:read'], ['orders:read']),
    ).toBe(false);
  });
});
