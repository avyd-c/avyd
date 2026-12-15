import { randomUUID } from 'crypto';
import { DeviceRepository } from './device.repository';

const userId = randomUUID();

function setup() {
  const device = {
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    findMany: jest.fn(),
    findFirst: jest.fn(),
    updateMany: jest.fn(),
  };
  device.findMany.mockResolvedValue([]);
  device.findFirst.mockResolvedValue(null);
  device.updateMany.mockResolvedValue({ count: 1 });

  const prisma = { device };
  const repository = new DeviceRepository(prisma as never);
  return { repository, prisma, device };
}

/** One plain Prisma device row, token included. */
function deviceRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    userId,
    token: 'fcm-token-abcdefghijklmnopqrstuvwxyz',
    platform: 'android',
    sessionId: 'sid-1',
    lastSeenAt: new Date('2026-12-15T10:00:00.000Z'),
    revokedAt: null,
    createdAt: new Date('2026-12-15T09:00:00.000Z'),
    updatedAt: new Date('2026-12-15T10:00:00.000Z'),
    ...overrides,
  };
}

describe('DeviceRepository', () => {
  describe('findByToken', () => {
    it('reads by the globally unique token', async () => {
      const { repository, device } = setup();
      const row = deviceRow();
      device.findUnique.mockResolvedValue(row);

      const result = await repository.findByToken(row.token);

      expect(device.findUnique).toHaveBeenCalledWith({
        where: { token: row.token },
      });
      expect(result).toBe(row);
    });
  });

  describe('create', () => {
    it('inserts the token as sent, never a hash', async () => {
      const { repository, device } = setup();
      const data = {
        userId,
        token: 'fcm-token-abcdefghijklmnopqrstuvwxyz',
        platform: 'android' as const,
        sessionId: 'sid-1',
        lastSeenAt: new Date('2026-12-15T10:00:00.000Z'),
      };
      device.create.mockResolvedValue(deviceRow(data));

      await repository.create(data);

      // FCM sends to the raw token, so hashing it at rest is not an option.
      expect(device.create).toHaveBeenCalledWith({ data });
    });
  });

  describe('updateByToken', () => {
    it('updates the row the token identifies', async () => {
      const { repository, device } = setup();
      device.update.mockResolvedValue(deviceRow());

      await repository.updateByToken('token-1', { revokedAt: null });

      expect(device.update).toHaveBeenCalledWith({
        where: { token: 'token-1' },
        data: { revokedAt: null },
      });
    });
  });

  describe('findByIdAndOwner', () => {
    it('scopes the read by owner, so a foreign id reads as absent', async () => {
      const { repository, device } = setup();
      const id = randomUUID();
      const row = deviceRow();
      device.findFirst.mockResolvedValue(row);

      const result = await repository.findByIdAndOwner(id, userId);

      expect(device.findFirst).toHaveBeenCalledWith({
        where: { id, userId },
      });
      expect(result).toBe(row);
    });

    it('returns null for a malformed id without querying', async () => {
      const { repository, device } = setup();

      const result = await repository.findByIdAndOwner('not-a-uuid', userId);

      expect(result).toBeNull();
      expect(device.findFirst).not.toHaveBeenCalled();
    });

    it('returns null for a malformed owner without querying', async () => {
      const { repository, device } = setup();

      const result = await repository.findByIdAndOwner(randomUUID(), 'nope');

      expect(result).toBeNull();
      expect(device.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('revoke', () => {
    it('sets revokedAt only on a live row of that owner', async () => {
      const { repository, device } = setup();
      const id = randomUUID();

      await repository.revoke(id, userId);

      // Ownership is in the `where` itself: a row taken over by another
      // account can never be revoked by the old owner.
      expect(device.updateMany).toHaveBeenCalledWith({
        where: { id, userId, revokedAt: null },
        data: { revokedAt: expect.any(Date) as unknown as Date },
      });
    });

    it('is a silent no-op for a malformed id', async () => {
      const { repository, device } = setup();

      await repository.revoke('not-a-uuid', userId);

      expect(device.updateMany).not.toHaveBeenCalled();
    });

    it('is a silent no-op for a malformed owner', async () => {
      const { repository, device } = setup();

      await repository.revoke(randomUUID(), 'not-a-uuid');

      expect(device.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('revokeBySession', () => {
    it('revokes only that user’s live devices of the matching session', async () => {
      const { repository, device } = setup();

      await repository.revokeBySession(userId, 'sid-1');

      expect(device.updateMany).toHaveBeenCalledWith({
        where: { userId, sessionId: 'sid-1', revokedAt: null },
        data: { revokedAt: expect.any(Date) as unknown as Date },
      });
    });

    it('refuses to run without a session: an undefined filter would match every device', async () => {
      const { repository, device } = setup();

      await repository.revokeBySession(userId, '');

      expect(device.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('revokeAll', () => {
    it('revokes every live device of the user', async () => {
      const { repository, device } = setup();

      await repository.revokeAll(userId);

      expect(device.updateMany).toHaveBeenCalledWith({
        where: { userId, revokedAt: null },
        data: { revokedAt: expect.any(Date) as unknown as Date },
      });
    });
  });

  describe('findActiveByOwner', () => {
    it('reads only live devices of the owner, with the fields the FCM send needs', async () => {
      const { repository, device } = setup();
      const rows = [{ id: randomUUID(), token: 'tok', platform: 'android' }];
      device.findMany.mockResolvedValue(rows);

      const result = await repository.findActiveByOwner(userId);

      expect(device.findMany).toHaveBeenCalledWith({
        where: { userId, revokedAt: null },
        select: { id: true, token: true, platform: true },
      });
      expect(result).toBe(rows);
    });

    it('returns an empty list for a malformed owner without querying', async () => {
      const { repository, device } = setup();

      const result = await repository.findActiveByOwner('not-a-uuid');

      expect(result).toEqual([]);
      expect(device.findMany).not.toHaveBeenCalled();
    });
  });

  describe('toResponse', () => {
    it('maps to the wire shape and never echoes the token', () => {
      const { repository } = setup();
      const row = deviceRow({ token: 'super-secret-fcm-token' });

      const response = repository.toResponse(row as never);

      expect(response).toEqual({
        id: row.id,
        platform: 'android',
        lastSeenAt: '2026-12-15T10:00:00.000Z',
        createdAt: '2026-12-15T09:00:00.000Z',
      });
      // Not masked, not truncated: the token is simply absent.
      expect(JSON.stringify(response)).not.toContain('super-secret-fcm-token');
      expect(Object.keys(response).sort()).toEqual([
        'createdAt',
        'id',
        'lastSeenAt',
        'platform',
      ]);
    });
  });
});
