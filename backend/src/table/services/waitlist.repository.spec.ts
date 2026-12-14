import { randomUUID } from 'crypto';
import { WaitlistRepository } from './waitlist.repository';

const ownerId = randomUUID();
const entryId = randomUUID();

function setup() {
  const waitlistEntry = {
    create: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    updateMany: jest.fn(),
    deleteMany: jest.fn(),
  };
  const prisma = { waitlistEntry };
  const repository = new WaitlistRepository(prisma as never);
  return { repository, prisma, waitlistEntry };
}

/** The single argument of the first call to a mock. */
function firstArg(mock: jest.Mock): Record<string, unknown> {
  return (mock.mock.calls[0] as unknown as unknown[])[0] as Record<
    string,
    unknown
  >;
}

/** One stored waitlist row. */
function waitlistRow(overrides: Record<string, unknown> = {}) {
  return {
    id: entryId,
    userId: ownerId,
    customerName: 'علی',
    customerPhone: '',
    partySize: 2,
    notes: '',
    status: 'waiting',
    createdAt: new Date('2026-12-20T18:00:00.000Z'),
    ...overrides,
  };
}

describe('WaitlistRepository', () => {
  it('writes the tenant and every submitted column, leaving status to the default', async () => {
    const ctx = setup();
    ctx.waitlistEntry.create.mockResolvedValue(waitlistRow());

    await ctx.repository.create({
      userId: ownerId,
      customerName: 'علی',
      customerPhone: '09120000000',
      partySize: 2,
      notes: 'بیرون',
    });

    expect(firstArg(ctx.waitlistEntry.create).data).toEqual({
      userId: ownerId,
      customerName: 'علی',
      customerPhone: '09120000000',
      partySize: 2,
      notes: 'بیرون',
    });
  });

  it('scopes the single read by id AND tenant', async () => {
    const ctx = setup();

    await ctx.repository.findOwnedById(ownerId, entryId);

    expect(firstArg(ctx.waitlistEntry.findFirst)).toEqual({
      where: { id: entryId, userId: ownerId },
    });
  });

  it('treats a malformed id as absent instead of querying', async () => {
    const ctx = setup();

    expect(await ctx.repository.findOwnedById(ownerId, 'nope')).toBeNull();
    expect(ctx.waitlistEntry.findFirst).not.toHaveBeenCalled();
  });

  it('moves the status with the tenant and the read status in the same statement', async () => {
    const ctx = setup();
    ctx.waitlistEntry.updateMany.mockResolvedValue({ count: 1 });
    ctx.waitlistEntry.findFirst.mockResolvedValue(
      waitlistRow({ status: 'seated' }),
    );

    const row = await ctx.repository.updateStatus(
      ownerId,
      entryId,
      'waiting',
      'seated',
    );

    expect(firstArg(ctx.waitlistEntry.updateMany)).toEqual({
      // The read status is a precondition: a concurrent move matches nothing.
      where: { id: entryId, userId: ownerId, status: 'waiting' },
      data: { status: 'seated' },
    });
    expect(row).toMatchObject({ status: 'seated' });
  });

  it('returns null when the guarded status move matched nothing', async () => {
    const ctx = setup();
    ctx.waitlistEntry.updateMany.mockResolvedValue({ count: 0 });

    expect(
      await ctx.repository.updateStatus(
        ownerId,
        entryId,
        'waiting',
        'cancelled',
      ),
    ).toBeNull();
    expect(ctx.waitlistEntry.findFirst).not.toHaveBeenCalled();
  });

  it('deletes only the tenant row and reports whether it existed', async () => {
    const ctx = setup();
    ctx.waitlistEntry.deleteMany.mockResolvedValue({ count: 1 });

    expect(await ctx.repository.delete(ownerId, entryId)).toBe(true);
    expect(firstArg(ctx.waitlistEntry.deleteMany)).toEqual({
      where: { id: entryId, userId: ownerId },
    });
  });

  it('pages the tenant queue oldest first with the status filter', async () => {
    const ctx = setup();

    await ctx.repository.list(ownerId, {
      status: 'waiting',
      skip: 0,
      limit: 20,
    });

    expect(firstArg(ctx.waitlistEntry.findMany)).toMatchObject({
      where: { userId: ownerId, status: 'waiting' },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      skip: 0,
      take: 20,
    });
  });
});
