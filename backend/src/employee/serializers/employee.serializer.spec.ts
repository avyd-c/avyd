import { EmployeeSerializer } from './employee.serializer';

/**
 * Wire-contract pin for issue #25: every employee-shaped response must carry a
 * non-null `role: 'employee'` discriminator so the frontend POS/shift/proposal
 * flows can tell staff from the owner. The rest of the shape must stay stable.
 */
function employeeRow() {
  return {
    id: 'emp-1',
    ownerId: 'owner-1',
    username: 'sara',
    name: 'سارا',
    position: null,
    isActive: true,
    permissions: ['orders:read'],
    createdAt: new Date('2026-10-01T08:00:00.000Z'),
    updatedAt: new Date('2026-10-02T08:00:00.000Z'),
    cashRegisters: [{ cashRegisterId: 'reg-1' }],
  };
}

describe('EmployeeSerializer', () => {
  it('emits a non-null role discriminator of exactly "employee"', () => {
    const out = EmployeeSerializer.serialize(employeeRow());

    expect(out.role).toBe('employee');
    expect(typeof out.role).toBe('string');
  });

  it('keeps the existing employee wire shape (no password, _id preserved)', () => {
    const out = EmployeeSerializer.serialize(employeeRow());

    expect(out._id).toBe('emp-1');
    expect(out.ownerId).toBe('owner-1');
    expect(out.username).toBe('sara');
    expect(out.cashRegisters).toEqual(['reg-1']);
    expect(out.isActive).toBe(true);
    expect(out.permissions).toEqual(['orders:read']);
    expect(out).not.toHaveProperty('password');
  });

  it('defaults a row read before the migration to no permissions', () => {
    const legacy = { ...employeeRow(), permissions: undefined };

    const out = EmployeeSerializer.serialize(legacy as never);

    // An absent column is an empty grant, never a wildcard.
    expect(out.permissions).toEqual([]);
  });

  it('never emits an owner role for an employee row', () => {
    const out = EmployeeSerializer.serialize(employeeRow());

    expect(out.role).not.toBe('user');
    expect(out.role).not.toBe('admin');
  });
});
