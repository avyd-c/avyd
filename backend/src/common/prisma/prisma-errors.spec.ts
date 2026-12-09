import {
  isForeignKeyViolation,
  isPrismaCode,
  isUniqueViolation,
  prismaCode,
  uniqueViolationTargets,
} from './prisma-errors';

function prismaError(code: string, target?: unknown): Error {
  return Object.assign(new Error('prisma failure'), {
    code,
    meta: target === undefined ? undefined : { target },
  });
}

describe('prisma-errors', () => {
  it('reads the code structurally, so a test double classifies too', () => {
    expect(prismaCode(prismaError('P2002'))).toBe('P2002');
    expect(isPrismaCode(prismaError('P2025'), 'P2025')).toBe(true);
    expect(isPrismaCode(new Error('plain'), 'P2025')).toBe(false);
    expect(prismaCode(null)).toBeNull();
    expect(prismaCode('P2002')).toBeNull();
  });

  it('classifies only a unique violation as one', () => {
    expect(isUniqueViolation(prismaError('P2002'))).toBe(true);
    expect(isUniqueViolation(prismaError('P2003'))).toBe(false);
    expect(isUniqueViolation(new Error('plain'))).toBe(false);
  });

  it('classifies only a foreign-key violation as one', () => {
    expect(isForeignKeyViolation(prismaError('P2003'))).toBe(true);
    expect(isForeignKeyViolation(prismaError('P2002'))).toBe(false);
    expect(isForeignKeyViolation(new Error('plain'))).toBe(false);
  });

  it('reports the collided columns for a unique violation', () => {
    expect(uniqueViolationTargets(prismaError('P2002', ['email']))).toBe(
      'email',
    );
    expect(
      uniqueViolationTargets(prismaError('P2002', ['userId', 'orderNumber'])),
    ).toBe('userId,orderNumber');
    expect(uniqueViolationTargets(prismaError('P2002', 'phonenumber'))).toBe(
      'phonenumber',
    );
  });

  it('reports no target for a non-unique error', () => {
    expect(uniqueViolationTargets(prismaError('P2025'))).toBe('');
    expect(uniqueViolationTargets(prismaError('P2002'))).toBe('');
  });
});
