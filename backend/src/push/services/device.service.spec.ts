import { ConflictException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { DeviceService } from './device.service';

const userId = randomUUID();
const otherUserId = randomUUID();
const token = 'fcm-token-abcdefghijklmnopqrstuvwxyz';
const sessionId = 'sid-1';

/** One plain Prisma device row. */
function deviceRow(overrides: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    userId,
    token,
    platform: 'android',
    sessionId,
    lastSeenAt: new Date('2026-12-15T10:00:00.000Z'),
    revokedAt: null as Date | null,
    createdAt: new Date('2026-12-15T09:00:00.000Z'),
    updatedAt: new Date('2026-12-15T10:00:00.000Z'),
    ...overrides,
  };
}

function setup() {
  const repo = {
    findByToken: jest.fn(),
    create: jest.fn(),
    updateByToken: jest.fn(),
    findByIdAndOwner: jest.fn(),
    revoke: jest.fn(),
    revokeBySession: jest.fn(),
    revokeAll: jest.fn(),
    findActiveByOwner: jest.fn(),
    toResponse: jest.fn(
      (row: {
        id: string;
        platform: string;
        lastSeenAt: Date;
        createdAt: Date;
      }) => ({
        id: row.id,
        platform: row.platform,
        lastSeenAt: row.lastSeenAt.toISOString(),
        createdAt: row.createdAt.toISOString(),
      }),
    ),
  };
  const service = new DeviceService(repo as never);
  return { service, repo };
}

/** The update payload of the single `updateByToken` call. */
function updatePayload(repo: {
  updateByToken: jest.Mock;
}): Record<string, unknown> {
  const call = repo.updateByToken.mock.calls[0] as unknown as [
    string,
    Record<string, unknown>,
  ];
  return call[1];
}

describe('DeviceService', () => {
  describe('register', () => {
    it('creates a row for a token it has never seen', async () => {
      const { service, repo } = setup();
      const created = deviceRow();
      repo.findByToken.mockResolvedValue(null);
      repo.create.mockResolvedValue(created);

      const result = await service.register(
        userId,
        token,
        'android',
        sessionId,
      );

      expect(repo.create).toHaveBeenCalledWith({
        userId,
        token,
        platform: 'android',
        sessionId,
        lastSeenAt: expect.any(Date) as unknown as Date,
      });
      expect(repo.updateByToken).not.toHaveBeenCalled();
      expect(result).toEqual({
        id: created.id,
        platform: 'android',
        lastSeenAt: created.lastSeenAt.toISOString(),
        createdAt: created.createdAt.toISOString(),
      });
    });

    it('stores a null session when the access token carries no sid', async () => {
      const { service, repo } = setup();
      repo.findByToken.mockResolvedValue(null);
      repo.create.mockResolvedValue(deviceRow({ sessionId: null }));

      await service.register(userId, token, 'android');

      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({ sessionId: null }),
      );
    });

    it('replays on the same row: id and createdAt unchanged, lastSeenAt bumped', async () => {
      const { service, repo } = setup();
      const existing = deviceRow();
      const bumped = deviceRow({
        id: existing.id,
        createdAt: existing.createdAt,
        lastSeenAt: new Date('2026-12-15T11:00:00.000Z'),
      });
      repo.findByToken.mockResolvedValue(existing);
      repo.updateByToken.mockResolvedValue(bumped);

      const result = await service.register(userId, token, 'android', 'sid-2');

      const data = updatePayload(repo);
      // A replay is an update of the same row, never a second insert.
      expect(repo.create).not.toHaveBeenCalled();
      expect(repo.updateByToken).toHaveBeenCalledWith(
        token,
        expect.any(Object),
      );
      expect(data).not.toHaveProperty('createdAt');
      // Same owner: the row does not move.
      expect(data).not.toHaveProperty('userId');
      expect(data).toMatchObject({
        platform: 'android',
        sessionId: 'sid-2',
        revokedAt: null,
        lastSeenAt: expect.any(Date) as unknown as Date,
      });
      expect(result.id).toBe(existing.id);
      expect(result.createdAt).toBe(existing.createdAt.toISOString());
      expect(result.lastSeenAt).toBe(bumped.lastSeenAt.toISOString());
    });

    it('un-revokes a token the same user had revoked', async () => {
      const { service, repo } = setup();
      const revoked = deviceRow({
        revokedAt: new Date('2026-12-14T09:00:00Z'),
      });
      repo.findByToken.mockResolvedValue(revoked);
      repo.updateByToken.mockResolvedValue(deviceRow({ id: revoked.id }));

      await service.register(userId, token, 'android', sessionId);

      expect(updatePayload(repo)).toMatchObject({ revokedAt: null });
    });

    it('keeps the stored session on a same-user replay without a sid', async () => {
      const { service, repo } = setup();
      const existing = deviceRow({ sessionId: 'stored-session' });
      repo.findByToken.mockResolvedValue(existing);
      repo.updateByToken.mockResolvedValue(existing);

      await service.register(userId, token, 'android');

      // A replay with no sid claim must not orphan the device from the
      // session a later logout revokes.
      expect(updatePayload(repo)).toMatchObject({
        sessionId: 'stored-session',
      });
    });

    it('overwrites the session on a cross-user move even without a sid', async () => {
      const { service, repo } = setup();
      const foreign = deviceRow({
        userId: otherUserId,
        sessionId: 'old-session',
      });
      repo.findByToken.mockResolvedValue(foreign);
      repo.updateByToken.mockResolvedValue(deviceRow({ userId }));

      await service.register(userId, token, 'android');

      // The old account's session is not the new owner's: it must not stay.
      expect(updatePayload(repo)).toMatchObject({ userId, sessionId: null });
    });

    it('moves ownership when another user registers a live token', async () => {
      const { service, repo } = setup();
      const foreign = deviceRow({ userId: otherUserId, revokedAt: null });
      repo.findByToken.mockResolvedValue(foreign);
      repo.updateByToken.mockResolvedValue(
        deviceRow({ id: foreign.id, userId }),
      );

      await service.register(userId, token, 'android', sessionId);

      // One token is one row: the new account takes it over instead of
      // inserting a duplicate the unique index would reject.
      expect(repo.create).not.toHaveBeenCalled();
      expect(updatePayload(repo)).toMatchObject({
        userId,
        revokedAt: null,
        platform: 'android',
        sessionId,
        lastSeenAt: expect.any(Date) as unknown as Date,
      });
    });

    it('refuses a revoked token owned by another user with 409 and no write', async () => {
      const { service, repo } = setup();
      repo.findByToken.mockResolvedValue(
        deviceRow({
          userId: otherUserId,
          revokedAt: new Date('2026-12-14T09:00:00Z'),
        }),
      );

      const failure = service.register(userId, token, 'android', sessionId);

      await expect(failure).rejects.toBeInstanceOf(ConflictException);
      await expect(failure).rejects.toThrow('push.device_token_revoked');
      expect(repo.create).not.toHaveBeenCalled();
      expect(repo.updateByToken).not.toHaveBeenCalled();
      expect(repo.toResponse).not.toHaveBeenCalled();
    });

    it('retries once when the unique token index loses the insert race', async () => {
      const { service, repo } = setup();
      const winner = deviceRow();
      repo.findByToken
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(winner);
      repo.create.mockRejectedValue({ code: 'P2002' });
      repo.updateByToken.mockResolvedValue(winner);

      const result = await service.register(
        userId,
        token,
        'android',
        sessionId,
      );

      // First read saw nothing; the insert collided; the retry reads the
      // winner and updates it instead of surfacing the constraint error.
      expect(repo.findByToken).toHaveBeenCalledTimes(2);
      expect(repo.create).toHaveBeenCalledTimes(1);
      expect(repo.updateByToken).toHaveBeenCalledWith(
        token,
        expect.any(Object),
      );
      expect(result.id).toBe(winner.id);
    });

    it('re-reads the winner on a second collision instead of a 500', async () => {
      const { service, repo } = setup();
      const winner = deviceRow();
      repo.findByToken
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(winner);
      repo.create.mockRejectedValue({ code: 'P2002' });
      repo.updateByToken.mockResolvedValue(winner);

      const result = await service.register(
        userId,
        token,
        'android',
        sessionId,
      );

      // Two lost inserts still end on the update path, never on a raw P2002.
      expect(repo.findByToken).toHaveBeenCalledTimes(3);
      expect(repo.updateByToken).toHaveBeenCalledWith(
        token,
        expect.any(Object),
      );
      expect(result.id).toBe(winner.id);
    });

    it('reports a row that vanished mid-update as 404, never a 500', async () => {
      const { service, repo } = setup();
      repo.findByToken.mockResolvedValue(deviceRow());
      repo.updateByToken.mockRejectedValue({ code: 'P2025' });

      const failure = service.register(userId, token, 'android', sessionId);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('push.device_not_found');
      expect(repo.toResponse).not.toHaveBeenCalled();
    });
  });

  describe('revoke', () => {
    it('revokes the caller’s own live device', async () => {
      const { service, repo } = setup();
      const row = deviceRow();
      repo.findByIdAndOwner.mockResolvedValue(row);
      repo.revoke.mockResolvedValue(undefined);

      await service.revoke(row.id, userId);

      expect(repo.findByIdAndOwner).toHaveBeenCalledWith(row.id, userId);
      // The owner is repeated in the write, not only in the read above.
      expect(repo.revoke).toHaveBeenCalledWith(row.id, userId);
    });

    it('reports a missing or foreign id as 404 and writes nothing', async () => {
      const { service, repo } = setup();
      repo.findByIdAndOwner.mockResolvedValue(null);

      const failure = service.revoke(randomUUID(), userId);

      await expect(failure).rejects.toBeInstanceOf(NotFoundException);
      await expect(failure).rejects.toThrow('push.device_not_found');
      expect(repo.revoke).not.toHaveBeenCalled();
    });

    it('is idempotent: an already revoked device is a silent success', async () => {
      const { service, repo } = setup();
      repo.findByIdAndOwner.mockResolvedValue(
        deviceRow({ revokedAt: new Date('2026-12-14T09:00:00Z') }),
      );

      await expect(
        service.revoke(randomUUID(), userId),
      ).resolves.toBeUndefined();

      // Already revoked: same 200 message, no second write.
      expect(repo.revoke).not.toHaveBeenCalled();
    });
  });

  describe('revokeBySession', () => {
    it('only touches the matching session of that user', async () => {
      const { service, repo } = setup();
      repo.revokeBySession.mockResolvedValue(undefined);

      await service.revokeBySession(userId, sessionId);

      expect(repo.revokeBySession).toHaveBeenCalledWith(userId, sessionId);
      // Signing out of one device must never close the others.
      expect(repo.revokeAll).not.toHaveBeenCalled();
    });

    it('never throws when no device matches the session', async () => {
      const { service, repo } = setup();
      repo.revokeBySession.mockResolvedValue(undefined);

      await expect(
        service.revokeBySession(userId, 'unknown-session'),
      ).resolves.toBeUndefined();
    });

    it('skips the write when there is no session to revoke', async () => {
      const { service, repo } = setup();

      await service.revokeBySession(userId, '');

      expect(repo.revokeBySession).not.toHaveBeenCalled();
    });
  });

  describe('revokeAll', () => {
    it('revokes every live device of the user', async () => {
      const { service, repo } = setup();
      repo.revokeAll.mockResolvedValue(undefined);

      await service.revokeAll(userId);

      expect(repo.revokeAll).toHaveBeenCalledWith(userId);
    });

    it('never throws for a user with no devices', async () => {
      const { service, repo } = setup();
      repo.revokeAll.mockResolvedValue(undefined);

      await expect(service.revokeAll(userId)).resolves.toBeUndefined();
    });
  });
});
