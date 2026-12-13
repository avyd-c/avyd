import type {
  CashRegister,
  Employee,
  Shift,
} from '../../generated/prisma/client';

/**
 * The employee↔register link row as Prisma returns it when the relation is
 * included. The wire keeps a bare array of register ids, exactly as the old
 * Mongoose serializer emitted.
 */
type EmployeeCashRegisterLink = { cashRegisterId: string };

type EmployeeRow = Pick<
  Employee,
  | 'id'
  | 'ownerId'
  | 'username'
  | 'name'
  | 'position'
  | 'isActive'
  | 'permissions'
  | 'createdAt'
  | 'updatedAt'
> & { cashRegisters?: EmployeeCashRegisterLink[] | null };

type CashRegisterRow = Pick<
  CashRegister,
  | 'id'
  | 'ownerId'
  | 'name'
  | 'location'
  | 'isActive'
  | 'createdAt'
  | 'updatedAt'
>;

type ShiftRow = Pick<
  Shift,
  | 'id'
  | 'ownerId'
  | 'employeeId'
  | 'cashRegisterId'
  | 'clockInAt'
  | 'clockOutAt'
  | 'status'
  | 'notes'
  | 'openingCash'
  | 'closingCash'
  | 'cashSalesTotal'
  | 'expectedCash'
  | 'discrepancy'
  | 'orderCount'
>;

/**
 * Wire-compatible serializers for the employee module.
 *
 * They accept plain Prisma rows (no `toObject()`), pick the fields explicitly
 * — never spreading the row, which would leak the password hash — and restore
 * `_id`. Nullable columns become `undefined` so JSON keeps omitting them,
 * matching the old document output.
 */
export class EmployeeSerializer {
  static serialize(emp: EmployeeRow) {
    return {
      _id: emp.id,
      ownerId: emp.ownerId,
      // Wire discriminator (issue #25): employee responses carry the literal
      // role so the frontend can keep staff in the cashier/shift/proposal
      // flows instead of rendering them as the owner. The owner's role comes
      // from its own persisted row via UserSerializer and is untouched here.
      role: 'employee',
      username: emp.username,
      name: emp.name,
      position: emp.position ?? undefined,
      // #257: the capability grant is part of the row's wire shape; an old row
      // read before the migration defaults to none.
      permissions: emp.permissions ?? [],
      cashRegisters: (emp.cashRegisters ?? []).map(
        (link) => link.cashRegisterId,
      ),
      isActive: emp.isActive !== false,
      createdAt: emp.createdAt,
      updatedAt: emp.updatedAt,
    };
  }
}

export class CashRegisterSerializer {
  static serialize(cr: CashRegisterRow) {
    return {
      _id: cr.id,
      ownerId: cr.ownerId,
      name: cr.name,
      location: cr.location ?? undefined,
      isActive: cr.isActive !== false,
      createdAt: cr.createdAt,
      updatedAt: cr.updatedAt,
    };
  }
}

export class ShiftSerializer {
  static serialize(shift: ShiftRow, extra?: Record<string, unknown>) {
    const clockIn = shift.clockInAt ? new Date(shift.clockInAt) : null;
    const clockOut = shift.clockOutAt ? new Date(shift.clockOutAt) : null;
    const durationMinutes =
      clockIn && clockOut
        ? Math.round((clockOut.getTime() - clockIn.getTime()) / 60000)
        : clockIn
          ? Math.round((Date.now() - clockIn.getTime()) / 60000)
          : 0;
    return {
      _id: shift.id,
      ownerId: shift.ownerId,
      employeeId: shift.employeeId ?? undefined,
      cashRegisterId: shift.cashRegisterId ?? undefined,
      clockInAt: clockIn ? clockIn.toISOString() : null,
      clockOutAt: clockOut ? clockOut.toISOString() : null,
      status: shift.status,
      notes: shift.notes,
      durationMinutes,
      openingCash: shift.openingCash ?? 0,
      closingCash: shift.closingCash ?? null,
      cashSalesTotal: shift.cashSalesTotal ?? 0,
      expectedCash: shift.expectedCash ?? 0,
      discrepancy: shift.discrepancy ?? 0,
      orderCount: shift.orderCount ?? 0,
      ...extra,
    };
  }
}
